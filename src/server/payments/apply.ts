import {pollingMode,referenceFor} from "./polling";
/**
 * Apply a provider state to a registration and its payment ledger.
 *
 * The signed webhook, the reconciliation pass's provider read and the attendee's
 * "check this payment" refresh all end in `applyProviderPaymentToRegistration`,
 * which re-reads registration and ledger state under the write lock. The
 * reservation, ledger and notification outbox commit or roll back together.
 */

import { parseJsonObject as parseData } from "@/lib/json";
import { query, withTransaction } from "@/lib/db.server";
import { enqueueForRegistration } from "@/server/notifications/outbox";
import { finalFeePaise, generateTicketId } from "@/server/registration/helpers";
import { recomputeCouponUsedCount, recomputeEventCounters, reconcileEventWaitlist } from "@/server/registration/waitlist";
import { paymentConfirmationDisposition } from "./guard";
import { findProviderLedger, syncPaymentLedger } from "./ledger";
import {
	PAYGATE_PROVIDER,
	deploymentNamespace,
	eventMatchesStatus,
	eventTypeForStatus,
	getConfig,
	readProviderPayment,
	resolveProviderTransition,
	validateProviderPayment,
	type ProviderPayment,
	type Transition,
	type TransitionAction,
} from "./paygate";

export interface ApplyRegistration {
	id: string;
	event_id: string;
	registration_status: string | null;
	payment_status: string | null;
	ticket_id: string | null;
	coupon_code: string | null;
	payment_data: string | null;
	final_fee_paise: number;
	discount_paise: number;
	base_fee_paise: number;
	amount: number | null;
}

/** Remember a webhook event id so a retry is recognised. */
function appendEventId(data: Record<string, unknown>, eventId: string): Record<string, unknown> {
	const seen = Array.isArray(data.eventIds) ? (data.eventIds as unknown[]).map(String) : [];
	if (eventId && !seen.includes(eventId)) seen.push(eventId);
	// Keep the list bounded; only recent ids matter for replay detection.
	return { ...data, eventIds: seen.slice(-50) };
}

function hasEventId(data: Record<string, unknown>, eventId: string): boolean {
	const seen = Array.isArray(data.eventIds) ? (data.eventIds as unknown[]).map(String) : [];
	return seen.includes(eventId);
}

/** Merge provider fields into the registration's payment data. */
function updateProviderData(
	current: Record<string, unknown>,
	payment: ProviderPayment,
	patch: Record<string, unknown>,
): Record<string, unknown> {
	return {
		...current,
		provider: PAYGATE_PROVIDER,
		paymentId: payment.id,
		providerStatus: payment.status,
		requestedAmountPaise: payment.requestedAmountPaise,
		charges: (current.paymentId === payment.id ? current.charges : undefined) ?? payment.charges,
		payableAmountPaise: payment.payableAmountPaise,
		payableAmount: payment.payableAmount,
		paidAt: payment.paidAt || current.paidAt || "",
		...patch,
	};
}

async function confirmRegistration(
	registration: ApplyRegistration,
	payment: ProviderPayment,
	eventId: string,
): Promise<void> {
	const data = appendEventId(
		updateProviderData(parseData(registration.payment_data), payment, {
			manualReview: false,
			reviewReason: "",
		}),
		eventId,
	);

	await query(
		`UPDATE registrations
		    SET registration_status = 'confirmed',
		        payment_status = 'paid',
		        ticket_id = CASE WHEN ticket_id IS NULL OR ticket_id = '' THEN ? ELSE ticket_id END,
		        payment_data = ?
		  WHERE id = ?`,
		[generateTicketId(), JSON.stringify(data), registration.id],
	);

	await syncPaymentLedger(registration, payment, { manualReview: false, reviewReason: "" });
	await recomputeEventCounters(registration.event_id);
	if (registration.coupon_code) {
		await recomputeCouponUsedCount(registration.coupon_code, registration.event_id);
	}
}

async function cancelRegistration(
	registration: ApplyRegistration,
	payment: ProviderPayment,
	eventId: string,
	reason: string,
	manualReview: boolean,
): Promise<void> {
	const data = appendEventId(
		updateProviderData(parseData(registration.payment_data), payment, {
			manualReview,
			reviewReason: reason,
		}),
		eventId,
	);

	await query(
		`UPDATE registrations
		    SET registration_status = 'cancelled',
		        payment_status = CASE WHEN payment_status = 'paid' THEN payment_status ELSE 'failed' END,
		        payment_data = ?
		  WHERE id = ?`,
		[JSON.stringify(data), registration.id],
	);

	await syncPaymentLedger(registration, payment, { manualReview, reviewReason: reason });
	await reconcileEventWaitlist(registration.event_id, new Date().toISOString());
	await recomputeEventCounters(registration.event_id);
	if (registration.coupon_code) {
		await recomputeCouponUsedCount(registration.coupon_code, registration.event_id);
	}
}

export interface ProviderConfirmationResult {
	/** The transition the state machine chose. `""` when the read could not be applied. */
	action: TransitionAction | "";
	error?: string;
	duplicate?: boolean;
	/** Why nothing was applied: a stale read, a changed identity. */
	reason?: string;
	/** True when the caller's provider read must not be used (kept, retried later). */
	retry?: boolean;
	/** True when the registration row no longer exists. */
	missing?: boolean;
	registrationStatus?: string;
	paymentStatus?: string;
}

/**
 * Apply one confirmed provider payment to one registration, atomically.
 *
 * This is the single transition used by all three paths:
 *   - the signed webhook (after its signature check and identity validation),
 *   - the reconciliation pass's provider read,
 *   - the attendee's "check this payment" refresh.
 *
 * It takes the write lock, re-reads the row, and re-validates against the live
 * state — so a webhook, a poll and a user refresh that race produce one
 * transition, and a stale read (the identity or amount changed since it was
 * fetched) is refused rather than misapplied. The reservation state, the
 * payment row and the outbox rows commit together; no SMTP runs here.
 *
 * A confirmed registration can also repair missing outbox rows on replay.
 */
export async function applyProviderPaymentToRegistration(input: {
	registrationId: string;
	payment: ProviderPayment;
	eventType: string;
	/** "" when the provider was polled rather than signed. */
	eventId: string;
	/**
	 * Skip the provider identity/amount checks. Only for callers that already
	 * validated this exact payload (the webhook) — and even then amount and
	 * identity are re-checked against the live row below.
	 */
	revalidate?: boolean;
}): Promise<ProviderConfirmationResult> {
	return withTransaction(async (): Promise<ProviderConfirmationResult> => {
		const found = await query<Record<string, unknown> & ApplyRegistration>(
			`SELECT * FROM registrations WHERE id = ?`,
			[input.registrationId],
		);
		const registration = found.rows[0];
		if (!registration) return { action: "", missing: true };

		const live = parseData(registration.payment_data);
		if (live.provider !== PAYGATE_PROVIDER) {
			return { action: "", reason: "provider_changed", retry: true };
		}
		const superseded = Array.isArray(live.supersededPaymentIds)
			? (live.supersededPaymentIds as unknown[]).map(String)
			: [];
		const livePaymentId = String(live.paymentId ?? "");
		const supersededEvidence = Boolean(livePaymentId) && input.payment.id !== livePaymentId &&
			superseded.includes(input.payment.id);
		const supersededReason = "Payment received for a superseded payment session; finance must reconcile it";

		if (supersededEvidence) {
			// Apply the same amount and event-shape checks as the normal path.
			const expectedPaise = finalFeePaise(registration);
			if (expectedPaise <= 0 || input.payment.requestedAmountPaise !== expectedPaise) {
				return { action: "error", error: "Amount mismatch" };
			}
			if (!eventMatchesStatus(input.eventType, input.payment.status)) {
				return { action: "error", error: "Payment event type does not match payment status" };
			}
			// Never let evidence for an old session move the live registration:
			// it may already be paid for a newer session, or cancelled. Record
			// the money and leave the decision to finance.
			if (input.payment.status === "paid") {
				await syncPaymentLedger(registration, input.payment, {
					manualReview: true,
					reviewReason: supersededReason,
				});
				await query(
					`INSERT INTO admin_audit_log (id, event_id, registration_id, action, note, outcome)
					 VALUES (?, ?, ?, 'payment.manual-review', ?, 'success')`,
					[crypto.randomUUID(), registration.event_id, registration.id, supersededReason],
				);
				return {
					action: "manual_review",
					reason: supersededReason,
					registrationStatus: registration.registration_status ?? undefined,
					paymentStatus: registration.payment_status ?? undefined,
				};
			}
			return { action: "noop", reason: "superseded_session" };
		}

		// The read that produced this payment must still describe the live row.
		if (live.paymentId && String(live.paymentId) !== input.payment.id) {
			return { action: "", reason: "payment_id_changed", retry: true };
		}

		const finalPaise = finalFeePaise(registration);
		if (finalPaise <= 0 || finalPaise % 100 !== 0) {
			return { action: "", reason: "amount_not_payable" };
		}

		// A different valid adjustment still belongs to a different checkout.
		if (livePaymentId && Number(live.payableAmountPaise) > 0 &&
			Number(live.payableAmountPaise) !== input.payment.payableAmountPaise) {
			return { action: "error", error: "The payable amount differs from the saved checkout" };
		}
		if (input.revalidate !== false) {
			const validated = validateProviderPayment(input.payment, finalPaise / 100, {
				paymentId: input.payment.id,
				externalId: pollingMode()?referenceFor(deploymentNamespace(),registration.id):registration.event_id,
				registrationId: registration.id,
				environment: deploymentNamespace(),
			});
			if (!validated.ok) return { action: "", reason: validated.error };
		} else if (input.payment.requestedAmountPaise !== finalPaise) {
			return { action: "error", error: "Amount mismatch" };
		}

		if (!eventMatchesStatus(input.eventType, input.payment.status)) {
			return { action: "error", error: "Payment event type does not match payment status" };
		}

		const { payment, eventId } = input;
		const ledger = await findProviderLedger(registration.id, payment.id);
		if (ledger && ledger.registration_id !== registration.id) {
			return { action: "error", error: "Payment identity mismatch" };
		}
		const duplicate = Boolean(eventId && hasEventId(live, eventId));
		const refunded = registration.payment_status === "refunded" ||
			(ledger?.refunded_paise ?? 0) > 0 ||
			ledger?.status === "refunded" || ledger?.status === "partially_refunded";
		const collected = (ledger?.collected_paise ?? 0) > 0 || registration.payment_status === "paid";
		const review = ledger?.manual_review === 1 || live.manualReview === true;
		const paidEvidence = (payment.status === "paid" && input.eventType === "payment.paid" && collected) ||
			(duplicate && review && live.providerStatus === payment.status && input.eventType === "payment.late");
		const expectedLedgerStatus = review ? "manual_review" : "captured";
		const canRepair = !refunded && (
			(paidEvidence && (!ledger?.collected_paise || ledger.status !== expectedLedgerStatus)) ||
			(!ledger && !collected && live.providerStatus === payment.status && input.eventType !== "payment.late")
		);

		let transition: Transition = duplicate || refunded || collected
			? { action: "noop" }
			: resolveProviderTransition({
				eventType: input.eventType,
				registrationStatus: registration.registration_status ?? "",
				paymentStatus: registration.payment_status ?? "",
				amountMatches: true,
				paymentIdMatches: true,
			});

		if (transition.action === "confirm") {
			const disposition = await paymentConfirmationDisposition(registration);
			if (disposition.blocked) transition = { action: "manual_review", error: disposition.reason };
		}

		switch (transition.action) {
			case "confirm":
				await confirmRegistration(registration, payment, eventId);
				break;
			case "cancel":
				await cancelRegistration(registration, payment, eventId, "Payment was cancelled", false);
				break;
			case "manual_review": {
				const reason = transition.error ?? (input.eventType === "payment.late"
					? "The payment gateway detected a payment after the accepted payment window"
					: "The payment gateway reported payment after the registration seat was released");
				await cancelRegistration(registration, payment, eventId, reason, true);
				await query(
					`INSERT INTO admin_audit_log (id, event_id, registration_id, action, note, outcome)
					 VALUES (?, ?, ?, 'payment.manual-review', ?, 'success')`,
					[crypto.randomUUID(), registration.event_id, registration.id, reason],
				);
				break;
			}
			case "mark_expired": {
				const expired = appendEventId(updateProviderData(live, payment, { manualReview: false }), eventId);
				await query("UPDATE registrations SET payment_data = ? WHERE id = ?", [JSON.stringify(expired), registration.id]);
				await syncPaymentLedger(registration, payment);
				break;
			}
			case "noop": {
				const terminalReadAfterCancellation = !collected && !refunded && Boolean(live.eventCancelledAt) &&
					registration.registration_status === "cancelled" &&
					(payment.status === "expired" || payment.status === "cancelled");
				if ((eventId && !duplicate) || terminalReadAfterCancellation) {
					const remembered = terminalReadAfterCancellation && live.providerStatus !== "cancelled"
						? { ...live, providerStatus: payment.status } : live;
					await query("UPDATE registrations SET payment_data = ? WHERE id = ?", [
						JSON.stringify(appendEventId(remembered, eventId)), registration.id,
					]);
				}
				if (canRepair) {
					await syncPaymentLedger(registration, payment, {
						manualReview: review,
						reviewReason: ledger?.review_reason || String(live.reviewReason ?? ""),
					});
				}
				break;
			}
			case "error":
				return { action: "error", error: transition.error };
		}

		if (transition.action === "confirm" ||
			(transition.action === "noop" && registration.registration_status === "confirmed" &&
			 registration.payment_status === "paid" && !refunded)) {
			await enqueueForRegistration(registration.id);
		}

		const after = await query<{ registration_status: string; payment_status: string }>(
			`SELECT registration_status, payment_status FROM registrations WHERE id = ?`,
			[registration.id],
		);
		return {
			action: transition.action,
			duplicate,
			reason: transition.error,
			registrationStatus: after.rows[0]?.registration_status,
			paymentStatus: after.rows[0]?.payment_status,
		};
	});
}

/**
 * The attendee/admin "refresh this payment" operation.
 *
 * Reads the provider (bounded, validated) and applies the result through the
 * shared transition. Unlike the old local-only refresh it can confirm a payment
 * whose webhook was lost.
 *
 * The rule it must never break: **it may end a reservation only on an
 * affirmative provider answer.** A 404 is not one — it can mean a wrong or
 * versioned path, a key scoped to another merchant, or a retention window — so
 * an initialised reservation is held for the reconciliation pass and for an
 * operator instead of being released. A read that is switched off is reported
 * as unverified, not as a provider outage.
 */
export async function syncRegistrationWithProvider(
	registrationId: string,
	options: { fetchImpl?: typeof fetch; timeoutMs?: number; now?: number } = {},
): Promise<{
	state: ProviderConfirmationResult;
	providerReachable: boolean;
	/** False when the provider read is switched off, so nothing could be checked. */
	providerVerified: boolean;
	probablyExpired: boolean;
}> {
	const read = await readProviderPayment(
		await paymentIdFor(registrationId),
		{ registrationId },
		options.fetchImpl ?? fetch,
		getConfig(),
		options.timeoutMs,
	);

	if (read.kind === "ok") {
		const state = await applyProviderPaymentToRegistration({
			registrationId,
			payment: read.payment,
			eventType: eventTypeForStatus(read.payment.status),
			eventId: "",
		});
		return { state, providerReachable: true, providerVerified: true, probablyExpired: false };
	}

	if (read.kind === "disabled") {
		return {
			state: { action: "", reason: "provider_read_disabled", retry: false },
			providerReachable: true,
			providerVerified: false,
			probablyExpired: false,
		};
	}

	// A 404, 401/403 scope, 429, timeout or contradictory body: hold and retry.
	// In particular a 404 never releases an initialised reservation.
	return {
		state: {
			action: "",
			reason: read.kind === "invalid" ? "invalid_provider_response" : "provider_unavailable",
			retry: true,
		},
		providerReachable: false,
		providerVerified: false,
		probablyExpired: false,
	};
}

async function paymentIdFor(registrationId: string): Promise<string> {
	const found = await query<{ payment_data: string | null }>(
		"SELECT payment_data FROM registrations WHERE id = ?",
		[registrationId],
	);
	return String(parseData(found.rows[0]?.payment_data ?? null).paymentId ?? "");
}

export { finalFeePaise };
