/**
 * Registration commands: check-in/cancel/restore and the refund lifecycle,
 * dispatched (`applyRegistrationAction`) inside one audited transaction.
 */

import { getEdition, readyTrack, tracks } from "@/server/festival/edition.server";
import { query, withTransaction } from "@/lib/db.server";
import { parseJsonObject } from "@/lib/json";
import { audit } from "@/server/audit";
import {
	hasEventCapability,
	type Actor,
	type Assignment,
	type Capability,
} from "@/server/authz/capabilities";
import { loadAssignments } from "@/server/workspace/service";
import type { RegistrationAdminAction } from "./operations-types";
import { fail } from "@/server/http/errors";
import {
	cancelUnpaidRegistration,
	recomputeCouponUsedCount,
	recomputeEventCounters,
	reconcileEventWaitlist,
} from "@/server/registration/waitlist";
import {
	finalizeAcceptedOffer,
	reserveEventCapacity,
} from "@/server/registration/invariants";
import { registrationSettlementColumns, registrationSnapshot } from "@/server/registration/projection";
import { generatePaymentTicketId, generateTicketId } from "@/server/registration/helpers";
import {
	amendRefundAmount,
	approveRefund,
	recordExternalRefund,
	refundAmountPaise,
	updateRefundAttempt,
	withdrawRefund,
} from "@/server/payments/refunds";
import { paymentConfirmationDisposition } from "@/server/payments/guard";
import { manualQuote, offlinePayment } from "@/lib/offline-payment";
import { eventHasSessions } from "@/server/attendance/service";
import { enqueueForRegistration } from "@/server/notifications/outbox";
import {
	loadEvent,
	loadRegistration,
	num,
	str,
	type EventRow,
	type RegistrationRow,
} from "./operations-shared";

// ---------------------------------------------------------------------------
// registration commands
// ---------------------------------------------------------------------------

const ACTION_CAPABILITY: Record<RegistrationAdminAction, Capability> = {
	"check-in": "checkin.manage",
	cancel: "registrations.manage",
	"cancel-paid": "registrations.manage",
	"confirm-payment": "finance.manage",
	restore: "registrations.manage",
	"approve-review-refund": "finance.manage",
	"refund-submitted": "finance.manage",
	"refund-failed": "finance.manage",
	"mark-refunded": "finance.manage",
	"amend-refund": "finance.manage",
	"withdraw-refund": "finance.manage",
	"reopen-manual-payment": "finance.manage",
};

export interface RegistrationCommandInput {
	action?: unknown;
	note?: unknown;
	reference?: unknown;
	orderId?: unknown;
	amountPaise?: unknown;
	expectedRefundedPaise?: unknown;
	expectedRefundId?: unknown;
	method?: unknown;
	capacityOverride?: unknown;
}

export async function runRegistrationCommand(
	actor: Actor,
	registrationId: string,
	input: RegistrationCommandInput,
) {
	const registration = await loadRegistration(registrationId);
	const event = await loadEvent(str(registration.event_id));
	const assignments = await loadAssignments(actor.id);
	const context = { id: event.id, societyId: event.society_id };

	const action = str(input.action).trim() as RegistrationAdminAction;
	const note =
		str(input.note).trim() ||
		(actor.role === "admin" && action === "restore" ? "Restored by administrator" : "");
	if (action === "cancel-paid" && actor.role !== "admin")
		fail(403, "FORBIDDEN", "Only a branch admin can cancel a paid pass.");
	const capacityOverride = input.capacityOverride === true;

	// Unknown action: reject before consulting capabilities, so a typo is a 400
	// rather than a misleading 403.
	if (!Object.hasOwn(ACTION_CAPABILITY, action)) fail(400, "INVALID_ACTION", "Unknown registration action");

	if (!hasEventCapability(actor, ACTION_CAPABILITY[action], context, assignments)) {
		fail(404, "REGISTRATION_NOT_FOUND", "Registration not found");
	}

	if (action === "check-in" && (await eventHasSessions(event.id))) {
		fail(409, "USE_ATTENDANCE_V2", "Use the Attendance console for session-enabled events");
	}
	if (action === "check-in") {
		if (num(event.is_deleted) === 1 || str(event.status) !== "published") {
			fail(409, "CHECKIN_NOT_ACTIVE", "Check-in is only available while the event is published");
		}
		if (num(event.check_in_enabled) !== 1) {
			fail(409, "CHECKIN_DISABLED", "Check-in is not enabled for this event");
		}
	}
	if (action === "restore" && (num(event.is_deleted) === 1 || str(event.status) === "cancelled")) {
		fail(409, "EVENT_FINAL", "Cancelled or archived events cannot restore registrations");
	}
	if (
		(["approve-review-refund", "refund-submitted", "refund-failed", "mark-refunded",
		  "amend-refund", "withdraw-refund", "restore", "reopen-manual-payment"].includes(action)) &&
		!note
	) {
		fail(400, "NOTE_REQUIRED", "A note is required for this financial correction");
	}
	if (action === "restore" && capacityOverride && !hasEventCapability(actor, "events.edit", context, assignments)) {
		fail(403, "CAPACITY_FORBIDDEN", "Event management permission is required to override capacity");
	}

	const before = registrationSnapshot(registration);

	await withTransaction(async () => {
		const current = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [registrationId]);
		const reg = current.rows[0];
		if (!reg) fail(404, "REGISTRATION_NOT_FOUND", "Registration not found");

		// Re-read the actor's authority inside the write transaction: an
		// assignment revoked while this request was queued must not authorize
		// a financial or registration mutation.
		const liveAssignments = await loadAssignments(actor.id);
		if (!hasEventCapability(actor, ACTION_CAPABILITY[action], context, liveAssignments)) {
			fail(404, "REGISTRATION_NOT_FOUND", "Registration not found");
		}

		const regStatus = str(reg.registration_status);
		const payStatus = str(reg.payment_status);
		const data = parseJsonObject(reg.payment_data);
		const now = new Date().toISOString();

		const commandSettled = await applyRegistrationAction({
			actor, event, registrationId, action, note, capacityOverride, context,
			assignments: liveAssignments, reg, regStatus, payStatus, data, now, input,
		});
		if (commandSettled) return;
		if (action === "cancel" || action === "cancel-paid" || action === "restore" || action === "mark-refunded") {
			await reconcileEventWaitlist(event.id, now);
		}

		if (action !== "mark-refunded") {
			const saved = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [registrationId]);
			await audit({
				eventId: event.id, registrationId, actorId: actor.id,
				action: `registration.${action}`, note, before, after: registrationSnapshot(saved.rows[0]),
			});
		}

		// Derived counters and the notification intent belong to this command's
		// transaction: a committed mutation must not be able to lose them to a
		// crash or to a recompute error reported after the write already stood.
		const settled = await query<RegistrationRow>(
			`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`,
			[registrationId],
		);
		await recomputeEventCounters(event.id);
		const couponCode = str(settled.rows[0]?.coupon_code);
		if (couponCode) await recomputeCouponUsedCount(couponCode, event.id);
		if ((action === "confirm-payment" || action === "restore") &&
		    str(settled.rows[0]?.registration_status) === "confirmed") {
			await enqueueForRegistration(registrationId);
			if (action === "restore") {
				// Never revive a delivered, in-flight or bounced message. Only a ticket
				// suppressed by cancellation gets another delivery attempt.
				await query(`UPDATE notification_outbox SET status='pending', attempts=0,
				             last_error='', next_attempt_at=?, updated_at=?,
				             recipient=(SELECT user_email FROM registrations WHERE id=?)
				             WHERE registration_id=? AND kind='ticket' AND status='failed'
				               AND coalesce(sent_at,'')='' AND last_error LIKE 'NOTIFICATION_NO_LONGER_ELIGIBLE:%'`,
					[now, now, registrationId, registrationId]);
			}
		}
	});

	const saved = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [registrationId]);
	const row = saved.rows[0];

	const snapshot = registrationSnapshot(row);
	const canViewFinance = hasEventCapability(actor, "finance.manage", context, assignments) ||
		hasEventCapability(actor, "finance.view", context, assignments);
	if (snapshot && !canViewFinance) { snapshot.activeRefund = null; snapshot.manualQuote = null; snapshot.manualConfirmation = null; }
	return { registration: snapshot };
}


interface RegistrationCommandContext {
	actor: Actor;
	event: EventRow;
	registrationId: string;
	action: RegistrationAdminAction;
	note: string;
	capacityOverride: boolean;
	context: { id: string; societyId: string | null };
	assignments: Assignment[];
	input: RegistrationCommandInput;
	reg: RegistrationRow;
	regStatus: string;
	payStatus: string;
	data: Record<string, unknown>;
	now: string;
}
async function applyCheckIn(ctx: RegistrationCommandContext): Promise<boolean> {
	const { now, reg, regStatus, registrationId } = ctx;
	if (regStatus !== "confirmed") {
		fail(409, "NOT_CONFIRMED", "Only confirmed attendees can be checked in");
	}
	if (num(reg.checked_in) !== 1) {
		await query(`UPDATE registrations SET checked_in = 1, checked_in_at = ?, updated_at = ? WHERE id = ?`, [
			now, now, registrationId,
		]);
	}
	return false;
}

// Only the pass changes. A captured payment stays on the ledger until a separate refund.
async function applyCancelPaid(ctx: RegistrationCommandContext): Promise<boolean> {
	const { reg, actor, registrationId, event, now, data, regStatus, payStatus } = ctx;
	if (regStatus !== "confirmed" || payStatus !== "paid")
		fail(409, "STATUS_CHANGED", "Reopen the registration to see its current status.");
	if (
		data.manualReview ||
		reg.active_refund ||
		num(reg.refunded_paise) > 0 ||
		(
			await query(
				"SELECT 1 FROM registration_cancellation_requests WHERE registration_id=? AND status IN ('open','accepted')",
				[registrationId],
			)
		).rows.length
	)
		fail(409, "REFUND_REVIEW", "Resolve the existing payment or refund review first.");
	if (
		num(reg.checked_in) ||
		(await query("SELECT 1 FROM attendance_records WHERE registration_id=? LIMIT 1", [registrationId])).rows
			.length ||
		(
			await query(
				"SELECT 1 FROM events WHERE id=? AND (is_deleted=1 OR status IN ('completed','archived','cancelled') OR attendance_qualification_locked=1)",
				[event.id],
			)
		).rows.length
	)
		fail(409, "ATTENDANCE_LOCKED", "A checked-in pass or closed event cannot be cancelled here.");
	if (
		(
			await query(
				"SELECT 1 FROM notification_outbox WHERE registration_id=? AND kind='ticket' AND status='sending'",
				[registrationId],
			)
		).rows.length
	)
		fail(409, "SENDING", "Ticket email is being sent. Retry shortly.");
	data.adminCancellation = { cancelledAt: now, cancelledBy: actor.id, refund: false };
	await query(
		`UPDATE registrations SET registration_status='cancelled', payment_data=?,updated_at=? WHERE id=?`,
		[JSON.stringify(data), now, registrationId],
	);
	return false;
}
async function applyCancelRegistration(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, note, now, reg, regStatus, registrationId } = ctx;
	if (regStatus !== "cancelled") {
		try {
			await cancelUnpaidRegistration(reg as never, actor.id, note, now);
		} catch (error) {
			if (String((error as Error)?.message ?? error) === "PAID_REGISTRATION_REQUIRES_REQUEST") {
				fail(409, "PAID_REGISTRATION_REQUIRES_REQUEST", "Paid registrations must use the refund workflow");
			}
			throw error;
		}
		const refreshed = await query<RegistrationRow>(`SELECT r.*, ${registrationSettlementColumns} FROM registrations r WHERE id = ?`, [registrationId]);
		const nextData = parseJsonObject(refreshed.rows[0]?.payment_data);
		nextData.adminCancellation = { cancelledAt: now, cancelledBy: actor.id, note };
		await query(`UPDATE registrations SET payment_data = ?, updated_at = ? WHERE id = ?`, [
			JSON.stringify(nextData), now, registrationId,
		]);
	}
	return false;
}

async function applyConfirmPayment(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, data, event, note, now, payStatus, reg, regStatus, registrationId, input } = ctx;
	if (regStatus === "cancelled") {
		fail(409, "CANCELLED_REGISTRATION", "Restore the registration before confirming payment");
	}
	const alreadyPaid = regStatus === "confirmed" && payStatus === "paid";
	if (!alreadyPaid) {
		if (regStatus !== "pending" || payStatus !== "pending" || num(reg.amount) <= 0) {
			fail(409, "PAYMENT_NOT_PENDING", "This registration is not awaiting payment");
		}
		const quote = manualQuote(reg, data);
		if (!quote || quote.orderId !== str(input.orderId) ||
			(!offlinePayment({ ...data, registrationSource: reg.registration_source }) && Number(input.amountPaise) !== quote.amountPaise)) {
			fail(409, "CHECKOUT_CHANGED", "Payment details changed. Refresh and verify the exact amount again.");
		}
		const disposition = await paymentConfirmationDisposition({id: registrationId, event_id: event.id, registration_status: regStatus});
		if (disposition.blocked) fail(409, "EVENT_FINAL", disposition.reason);
		const reference = str(input.reference).trim();
		if (!reference || reference.length > 100 || reference.includes("\n") || reference.includes("\r")) fail(400, "REFERENCE_REQUIRED", "Enter the payment reference or receipt number.");
		if ((await query(`SELECT 1 FROM registrations WHERE id <> ? AND payment_status = 'paid'
			AND lower(trim(json_extract(CASE WHEN json_valid(payment_data) THEN payment_data END, '$.manualConfirmation.reference'))) = lower(?) LIMIT 1`,
			[registrationId, reference])).rows.length) fail(409, "REFERENCE_USED", "This reference is already recorded on another payment.");
		const { orderId, amountPaise } = quote;
		const finalPaise = num(reg.final_fee_paise) || num(reg.amount) * 100;
		const basePaise = num(reg.base_fee_paise) || finalPaise;
		const method = orderId ? "upi" : "offline";
		// Keep the bank order identity for late callbacks. Admin is the source of
		// confirmation, not a second capture alongside the original UPI order.
		const existing = (await query<{id:string; registration_id:string; status:string; provider_order_id:string; manual_review:number; collected_paise:number; clean_failure:number}>(
			`SELECT p.*,
			        (p.provider = 'paygate' AND p.status = 'failed' AND p.manual_review = 0
			         AND coalesce(p.review_reason, '') = '' AND p.collected_paise = 0 AND p.refunded_paise = 0
			         AND p.captured_payment_id IS NULL AND p.captured_at IS NULL
			         AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.payment_id = p.id AND a.status <> 'failed')
			         AND NOT EXISTS (SELECT 1 FROM payment_refunds f WHERE f.payment_id = p.id)) AS clean_failure
			   FROM payments p WHERE (p.registration_id = ? AND p.status <> 'cancelled')
			     OR (p.provider = 'paygate' AND p.provider_order_id = ?)`,
			[registrationId, orderId || null])).rows;
		if (existing.length || data.providerStatus === "expired") {
			// Only ignore uncredited failures of a different order. A missing current
			// order must not fall through to the new-ledger-row path below.
			const candidates = existing.filter(p => !p.clean_failure || !p.provider_order_id || p.provider_order_id === orderId);
			const row = candidates[0];
			if (candidates.length !== 1 || !row || !orderId || row.registration_id !== registrationId || row.provider_order_id !== orderId ||
				row.manual_review || row.collected_paise ||
				(data.providerStatus === "expired" ? !row.clean_failure : !["created", "pending"].includes(row.status))) {
				fail(409, "LEDGER_CHANGED", "This payment needs finance review. Refresh before continuing.");
			}
			await query(`UPDATE payments SET status='captured', collected_paise=?, confirmation_source='admin', payment_method='upi',
				captured_at=?, last_synced_at=?, updated_at=? WHERE id=?`, [amountPaise, now, now, now, row.id]);
		} else {
			await query(`INSERT INTO payments
				(id,registration_id,event_id,provider,provider_order_id,receipt,status,base_fee_paise,discount_paise,final_fee_paise,
				 collected_paise,refunded_paise,currency,payment_method,confirmation_source,captured_at,last_synced_at,manual_review,created_at,updated_at)
				VALUES (?,?,?,?,?,?,'captured',?,?,?,?,0,'INR',?,'admin',?,?,0,?,?)`,
				[crypto.randomUUID(), registrationId, event.id, orderId ? "paygate" : "manual", orderId || null,
				`manual_${registrationId}_${Date.now()}`.slice(0,120), basePaise, num(reg.discount_paise), finalPaise, amountPaise, method, now, now, now, now]);
		}
		if (!orderId) data.provider = "manual";
		data.paymentMethod = method;
		data.providerStatus = "manual_paid";
		data.paidAt = now;
		data.payableAmountPaise = amountPaise;
		data.payableAmount = (amountPaise / 100).toFixed(2);
		data.manualConfirmation = {
			confirmedAt: now,
			confirmedBy: actor.id,
			source: "admin",
			reference, amountPaise, method,
			note,
		};


		await query(
			`UPDATE registrations
			    SET registration_status = 'confirmed', payment_status = 'paid',
			        ticket_id = CASE WHEN ticket_id IS NULL OR ticket_id = '' THEN ? ELSE ticket_id END,
			        payment_data = ?, updated_at = ?
			  WHERE id = ?`,
			[generateTicketId(), JSON.stringify(data), now, registrationId],
		);
	}
	return false;
}

async function applyRestoreRegistration(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, capacityOverride, data, event, note, now, payStatus, reg, regStatus, registrationId } = ctx;
	const restoreEvent = await query<EventRow>(`SELECT * FROM events WHERE id = ?`, [event.id]);
	const row = restoreEvent.rows[0];
	if (!row || num(row.is_deleted) === 1 || str(row.status) === "cancelled") {
		fail(409, "EVENT_FINAL", "Cancelled or archived events cannot restore registrations");
	}
	if (regStatus !== "cancelled") {
		fail(409, "NOT_CANCELLED", "Only cancelled registrations can be restored");
	}

	const nowMs = Date.now();
	const restoreUserId = str(reg.user_id);
	if (
		reg.active_refund ||
		num(reg.refunded_paise) > 0 ||
		(
			await query(
				"SELECT 1 FROM registration_cancellation_requests WHERE registration_id=? AND status IN ('open','accepted')",
				[registrationId],
			)
		).rows.length
	)
		fail(409, "REFUND_REVIEW", "Check the existing refund before restoring.");
	if (
		(
			await query(
				`SELECT 1 FROM registrations WHERE event_id=? AND id<>? AND registration_status<>'cancelled' AND ((user_id IS NOT NULL AND user_id=?) OR (lower(trim(user_email))=lower(trim(?)) AND trim(user_email)<>'') OR (ieee_member_id=? AND ieee_member_id<>'')) LIMIT 1`,
				[event.id, registrationId, restoreUserId, str(reg.user_email), str(reg.ieee_member_id)],
			)
		).rows.length
	)
		fail(409, "DUPLICATE", "An active registration already exists for this attendee.");
	const edition = await getEdition(event.id);
	if (edition?.selection === "required") {
		const assignment = (
			await query<{ session_id: string }>(
				"SELECT session_id FROM festival_assignments WHERE registration_id=?",
				[registrationId],
			)
		).rows[0];
		const t = (await tracks(edition.id)).find((t) => t.session_id === assignment?.session_id);
		if (!t || !readyTrack(t) || t.used >= t.capacity || Date.parse(t.ends_at) <= nowMs)
			fail(409, "WORKSHOP_UNAVAILABLE", "The original workshop is full or unavailable.");
	}
	const capacity = await reserveEventCapacity(
		event.id,
		num(row.max_capacity),
		restoreUserId || null,
		nowMs,
		new Date(nowMs).toISOString(),
		edition ? false : capacityOverride,
	);
	if (!capacity.available) {
		fail(409, "EVENT_FULL", "Event is full. Use an explicit capacity override to restore this attendee.");
	}
	if (payStatus !== "paid" && payStatus !== "not_required") {
		fail(
			409,
			payStatus === "refunded" ? "REFUNDED_REGISTRATION" : "PAYMENT_REOPEN_REQUIRED",
			payStatus === "refunded"
				? "A refunded registration cannot be restored without a new payment"
				: "Reopen the payment before restoring this registration",
		);
	}

	data.manualReview = false;
	data.reviewResolution = {
		action: "restored",
		resolvedAt: now,
		resolvedBy: actor.id,
		note,
		capacityOverride,
	};
	await query(
		`UPDATE registrations
		    SET registration_status = 'confirmed',
		        ticket_id = CASE WHEN ticket_id IS NULL OR ticket_id = '' THEN ? ELSE ticket_id END,
		        payment_data = ?, updated_at = ?
		  WHERE id = ?`,
		[generateTicketId(), JSON.stringify(data), now, registrationId],
	);
	if (capacity.offer) {
		await finalizeAcceptedOffer(capacity.offer.id, registrationId, now);
	}
	return false;
}

async function applyApproveReviewRefund(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, data, event, note, now, reg, regStatus, registrationId, input } = ctx;
	const liveEvent = await loadEvent(event.id);
	const eventCancelled = liveEvent.status === "cancelled";
	if (regStatus !== "cancelled" || (!eventCancelled && data.manualReview !== true)) {
		fail(409, "REFUND_REVIEW_REQUIRED", "Approval requires an event cancellation or a payment under review");
	}
	if (input.expectedRefundedPaise !== num(reg.refunded_paise)) {
		fail(409, "REFUND_BALANCE_CHANGED", "Refresh the registration and review the remaining balance before approving");
	}
	if (!(await approveRefund({
		registrationId, amount: refundAmountPaise(input.amountPaise), actorId: actor.id, note, now,
		source: eventCancelled ? "event_cancel" : "late_capture",
		expectedRefundId: str(input.expectedRefundId) || undefined,
	}))) return true;
	return false;
}

async function applyAmendRefund(ctx: RegistrationCommandContext): Promise<boolean> {
	const { note, now, registrationId, input } = ctx;
	await amendRefundAmount({
		registrationId,
		expectedRefundId: str(input.expectedRefundId),
		amount: refundAmountPaise(input.amountPaise),
		note,
		now,
	});
	return false;
}

async function applyWithdrawRefund(ctx: RegistrationCommandContext): Promise<boolean> {
	const { note, now, registrationId, input } = ctx;
	await withdrawRefund({
		registrationId,
		expectedRefundId: str(input.expectedRefundId),
		expectedAmountPaise: input.amountPaise === undefined ? undefined : refundAmountPaise(input.amountPaise),
		note,
		now,
	});
	return false;
}

async function applyRecordRefundAttempt(ctx: RegistrationCommandContext): Promise<boolean> {
	const { action, note, now, registrationId, input } = ctx;
	const change = await updateRefundAttempt({
		registrationId, status: action === "refund-submitted" ? "submitted" : "failed",
		reference: str(input.reference).trim(), note: note.slice(0, 2000), now,
	});
	if (!change) return true;
	return false;
}

async function applyMarkRefunded(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, data, event, note, now, payStatus, regStatus, registrationId, input } = ctx;
	const amountPaise = refundAmountPaise(input.amountPaise);
	const reference = str(input.reference).trim();
	const refund = await recordExternalRefund({
		registrationId, amount: amountPaise, reference, actorId: actor.id, note, now,
		expectedRefundId: str(input.expectedRefundId) || undefined,
	});
	if (refund.duplicate) return true;

	const cancellation = await query(
		`UPDATE registration_cancellation_requests SET status = 'resolved', active_key = '', resolved_at = ?
		  WHERE registration_id = ? AND status IN ('open','accepted') RETURNING id`,
		[now, registrationId],
	);
	if (refund.full) data.manualReview = false;
	await query(
		`UPDATE registrations SET registration_status = ?, payment_status = ?, payment_data = ?
		  WHERE id = ?`,
		[refund.full || cancellation.rows.length ? "cancelled" : regStatus,
			refund.full ? "refunded" : payStatus, JSON.stringify(data), registrationId],
	);
	await audit({
		eventId: event.id, registrationId, actorId: actor.id,
		action: "registration.mark-refunded", note,
		after: { amountPaise, reference, paymentId: refund.paymentId, full: refund.full },
	});
	return false;
}

async function applyReopenManualPayment(ctx: RegistrationCommandContext): Promise<boolean> {
	const { actor, data, note, now, payStatus, reg, regStatus, registrationId } = ctx;
	if (regStatus !== "confirmed" || payStatus !== "paid" || !data.manualConfirmation || num(reg.refunded_paise) > 0) {
		fail(409, "NOT_MANUAL_PAYMENT", "Only a manually confirmed payment can be reopened");
	}
	if (num(reg.checked_in) === 1) {
		fail(409, "ALREADY_CHECKED_IN", "Checked-in registrations cannot be reopened");
	}
	const refundInProgress = await query(
		`SELECT 1 FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
		  WHERE p.registration_id = ? AND f.status IN ('queued', 'submitted', 'failed') LIMIT 1`,
		[registrationId],
	);
	if (refundInProgress.rows[0]) {
		fail(409, "REFUND_IN_PROGRESS", "A payment with an approved refund cannot be reopened");
	}
	const providerStatus = str(data.providerStatus);
	if (data.paymentId || providerStatus === "paid" || providerStatus === "captured") {
		fail(409, "PROVIDER_ALREADY_PAID", "Use refund or review actions for a verified UPI order.");
	}
	const previous = data.manualConfirmation;
	data.manualConfirmationReversal = {
		reversedAt: now,
		reversedBy: actor.id,
		note,
		previous,
	};
	delete data.manualConfirmation;
	data.providerStatus = "manual_pending";
	await query(
		`UPDATE payments SET status = 'cancelled', collected_paise = 0, manual_review = 0, updated_at = ?
		  WHERE registration_id = ? AND provider = 'manual' AND status != 'cancelled'`,
		[now, registrationId],
	);
	await query(
		`UPDATE registrations
		    SET registration_status = 'pending', payment_status = 'pending', ticket_id = NULL,
		        payment_ticket_id = CASE WHEN payment_ticket_id IS NULL OR payment_ticket_id = '' THEN ? ELSE payment_ticket_id END,
		        payment_data = ?, updated_at = ?
		  WHERE id = ?`,
		[generatePaymentTicketId(), JSON.stringify(data), now, registrationId],
	);
	return false;
}

/**
 * Apply one registration command inside the caller's transaction.
 *
 * Split by action so each command reads as its own rule set. Returns true when
 * the branch settled the command itself (its own audit/ledger writes are done
 * and the shared tail must not run again). The capability check, the
 * note/capacity guards, counters and notification intent stay in
 * `runRegistrationCommand` around this dispatch.
 */
async function applyRegistrationAction(ctx: RegistrationCommandContext): Promise<boolean> {
	switch (ctx.action) {
		case "check-in": return applyCheckIn(ctx);
		case "cancel": return applyCancelRegistration(ctx);
        case "cancel-paid": return applyCancelPaid(ctx);
		case "confirm-payment": return applyConfirmPayment(ctx);
		case "restore": return applyRestoreRegistration(ctx);
		case "approve-review-refund": return applyApproveReviewRefund(ctx);
		case "amend-refund": return applyAmendRefund(ctx);
		case "withdraw-refund": return applyWithdrawRefund(ctx);
		case "refund-submitted":
		case "refund-failed": return applyRecordRefundAttempt(ctx);
		case "mark-refunded": return applyMarkRefunded(ctx);
		case "reopen-manual-payment": return applyReopenManualPayment(ctx);
	}
}
