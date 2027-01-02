import { readCharges, type PaymentCharges } from "@/lib/payment-charges";
import {pollingMode,pollingWire,referenceFor,checkCollector,checkoutDisplay} from "./polling";
import { edition } from "@/lib/festival";
import { checkoutBlocked, getEdition } from "@/server/festival/edition.server";
/**
 * Payment initiation — port of `createPaymentForRegistration` and
 * `paymentSession` from the legacy helper, corrected against the
 * provider's own create contract.
 *
 * The provider call is `POST {origin}/v1/payments` — not `/v4/payments`, which
 * PayGate does not mount and answers with its dashboard's HTML. The request is
 * strict JSON with no unknown fields:
 *
 *   { "amount": 500, "name": "Attendee", "external_id": "<event id>",
 *     "metadata": { "registration_id": "<uuid>", "environment": "<namespace>" } }
 *
 * `amount` is **whole rupees**; the provider multiplies by 100 and owns the
 * paise fingerprint, returning `requested_amount: "500.00"` and
 * `payable_amount: "500.37"`. `Idempotency-Key` is mandatory and scoped to the
 * registration plus a fingerprint of the request body, so a retry with the same
 * amount replays the same payment while a changed amount is a conflict rather
 * than a silently truncated replay.
 *
 * Safety rules this file exists to keep:
 *
 *   - **never a second charge.** A create that fails in a way that may have
 *     been applied (timeout, dropped socket, non-JSON 200, truncated body) is
 *     persisted as *unverified* before the error is returned, and every later
 *     attempt re-reads that session instead of creating a new one. If the
 *     provider does not know the key at all, a retry reuses it; if the provider
 *     holds it, a replayed create returns the same payment.
 *   - **never a local cancellation on ambiguity.** A timeout or an unreadable
 *     answer says nothing about the payment, so it never cancels a
 *     registration: only a signed provider event or an affirmative status read
 *     may do that.
 */

import { parseJsonObject as parseData } from "@/lib/json";
import { query, withTransaction } from "@/lib/db.server";
import { buildFileUrl } from "@/lib/records";
import { finalFeePaise } from "@/server/registration/helpers";
import {
	PAYGATE_PROVIDER,
	deploymentNamespace,
	expectedRequestedPaise,
	getConfig,
	idempotencyKeyForRegistration,
	validateProviderPayment,
	paymentConfigured,
	paygateActive,
} from "./paygate";
import {
	PAYGATE_STATUS_PATH,
	ProviderHttpError,
	callProvider,
	providerFailureOf,
	readProviderBody,
} from "./contract";

export interface PaymentRegistration {
	id: string;
	user_id: string | null;
	user_name: string | null;
	user_email: string | null;
	user_phone?: string | null;
	event_id: string;
	registration_status: string | null;
	payment_status: string | null;
	ticket_id: string | null;
	payment_ticket_id: string | null;
	payment_data: string | null;
	final_fee_paise: number;
	discount_paise: number;
	base_fee_paise: number;
	amount: number | null;
}

export type InitiateResult =
	| {
			ok: true;
			status: 200;
			paymentRequired: boolean;
			amount: number;
			paymentId: string;
			providerStatus: string;
			upiUri: string;
			expiresAt: string;
			alreadyPaid: boolean;
			createdAt: string;
			transactionNote: string;
			charges?: PaymentCharges;
			requestedAmountPaise: number;
			payableAmountPaise: number;
			payableAmount: string;
	  }
	| {
			ok: false;
			status: number;
			code: string;
			error: string;
			/** True when the provider may already hold the payment. */
			unverified?: boolean;
			/** True when this needs an operator, not another attendee retry. */
			operatorReview?: boolean;
	  };

/**
 * The exact create attempt, persisted when its outcome is unknown.
 *
 * `request` is the DTO that was posted and `idempotencyKey` the key it was
 * posted with. Because the provider fingerprints `{amount,name,external_id,
 * metadata}` per key, replaying *this immutable pair* is safe and idempotent:
 * it either creates the payment once or returns the payment the lost answer
 * would have described. Nothing else may be posted while an unresolved
 * attempt exists.
 */
export interface CreateAttempt {
	idempotencyKey: string;
	request: Record<string, unknown>;
	requestedAt: string;
}

/** Why an unresolved attempt blocks a different request. */
export interface AttemptReview {
	reason: string;
	attemptedAmount: number;
	requestedAmount: number;
	since: string;
}

function createAttemptOf(data: Record<string, unknown>): CreateAttempt | null {
	const attempt = data.createAttempt as Partial<CreateAttempt> | undefined;
	if (!attempt || typeof attempt !== "object") return null;
	if (typeof attempt.idempotencyKey !== "string" || !attempt.request) return null;
	return {
		idempotencyKey: attempt.idempotencyKey,
		request: attempt.request as Record<string, unknown>,
		requestedAt: String(attempt.requestedAt ?? ""),
	};
}

/** Is this attempt exactly the request we would post now? */
export function sameCreateRequest(left: unknown, right: unknown): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

/** The create body, exactly as the provider's strict decoder expects it. */
export function buildCreateBody(registration: PaymentRegistration): Record<string, unknown> {
	if (pollingMode()) return { amount: payableAmountString(finalFeePaise(registration)),reference:referenceFor(deploymentNamespace(), registration.id) };
	return {
		// Whole rupees: the provider multiplies by 100 itself.
		amount: finalFeePaise(registration) / 100,
		// The attendee's name, as the provider echoes it back (`name`, length
		// 1-120). It is display metadata; payment matching never uses it.
		name:
			String(registration.user_name ?? "").trim().slice(0, 120) ||
			String(registration.user_email ?? "").trim().slice(0, 120) ||
			"IEEE Sahrdaya attendee",
		external_id: registration.event_id,
		metadata: {
			registration_id: registration.id,
			environment: deploymentNamespace(),
		},
	};
}

/**
 * The idempotency key: registration + environment + request fingerprint.
 *
 * The provider scopes keys to the merchant, so a key that changes with the
 * amount can never replay a stale ₹100 payment for a ₹500 request. Reusing the
 * key with identical content is exactly the retry the provider deduplicates.
 *
 * `previousPaymentId` is the identity of the session this attempt replaces. It
 * is empty for the first attempt. Once a provider session is authoritatively
 * terminal (`expired`/`cancelled`), its id is recorded and the replacement gets
 * a *different* key; without that, the provider would replay the terminal
 * session forever instead of opening a new one.
 */
export function idempotencyKeyFor(body: Record<string, unknown>, previousPaymentId = ""): string {
	const metadata = body.metadata as Record<string, unknown>;
	const previous = String(previousPaymentId ?? "").trim();
	return idempotencyKeyForRegistration(
		`${String(metadata.registration_id)}-${Number(body.amount)}${previous ? `-${previous}` : ""}`,
	);
}

function payableAmountString(paise: number): string {
	return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

/** What the IEEE frontend session needs, from a persisted or fresh payment. */
function sessionFrom(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	options: { providerStatus: string; alreadyPaid: boolean },
): Extract<InitiateResult, { ok: true }> {
	const finalPaise = finalFeePaise(registration);
	const payablePaise = Number(data.payableAmountPaise ?? 0);
	const requestedPaise = Number(data.requestedAmountPaise ?? expectedRequestedPaise(finalPaise / 100));
	return {
		ok: true,
		status: 200,
		paymentRequired: true,
		amount: finalPaise / 100,
		paymentId: String(data.paymentId ?? ""),
		providerStatus: options.providerStatus,
		...checkoutDisplay(data),
		alreadyPaid: options.alreadyPaid,
		createdAt: String(data.createdAt ?? ""),
		transactionNote: String(data.transactionNote ?? ""),
		charges: readCharges(data.charges, requestedPaise, payablePaise),
		requestedAmountPaise: requestedPaise,
		payableAmountPaise: payablePaise,
		payableAmount: payableAmountString(payablePaise),
	};
}

/**
 * What the provider's create call actually said.
 *
 * A create is not only "a fresh pending session". The provider deduplicates by
 * `Idempotency-Key`, so the same POST can replay an older session — and that
 * session may be `expired`/`cancelled` (replace it) or `paid` (stop). Treating
 * every non-pending replay as "ambiguous" is what trapped attendees: it turned
 * a known terminal answer into an unverified state that no later retry could
 * leave.
 */
type CreateOutcome =
	| { kind: "created"; paymentId: string; data: Record<string, unknown> }
	| { kind: "terminal"; paymentId: string; status: "expired" | "cancelled" }
	| { kind: "paid"; paymentId: string };

/**
 * Call the provider's create endpoint and persist a usable session.
 *
 * Returns the outcome on success. Throws a classified `ProviderHttpError` when
 * the answer is unreadable; on `ambiguous` the caller *must* record the attempt
 * before surfacing anything, and this function has done so already when the
 * provider returned an id it could not use.
 */
async function createAtProvider(
	registration: PaymentRegistration,
	body: Record<string, unknown>,
	options: { idempotencyKey: string; fetchImpl: typeof fetch },
): Promise<CreateOutcome | null> {
	if(await checkoutBlocked(registration.event_id)) return null;
	const config = getConfig();
	const fetchImpl = options.fetchImpl;
	if (config.festivalMerchant && (
		(await getEdition(registration.event_id))?.id !== edition ||
		!["1200.00", "1600.00"].includes(String(body.amount))
	)) return null;
	if (config.stagingPilot && (registration.event_id !== "infinia-3-staging" || parseData(registration.payment_data).pilotConsent !== true || !["1200.00","1600.00"].includes(String(body.amount)))) return null;
	if(pollingMode()) await callProvider(async()=>{await checkCollector(fetchImpl,config.url,config.production,config.stagingPilot,config.festivalMerchant ? { key: config.apiKey, requireReady: false } : undefined); return new Response()});
	const response = await callProvider(() =>
		fetchImpl(`${config.url}${PAYGATE_STATUS_PATH}`, {
			method: "POST",redirect:"error",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json",
				Authorization: `Bearer ${config.apiKey}`,
				// Exactly the key of the attempt being made or replayed.
				"Idempotency-Key": options.idempotencyKey,
			},
			// `externalId` is the event id, which the provider echoes back.
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(8_000),
		}),
	);

	// 201 is a new payment; 200 is the provider replaying the same
	// idempotency key, which is the resume path and equally valid.
	const raw = await readProviderBody<unknown>(response, {
		operation: "The payment creation request",
		acceptStatus: (status) => status === 200 || status === 201,
	});
	const checked = validateProviderPayment(pollingMode()?pollingWire(raw,deploymentNamespace(),registration.id):raw, Number(body.amount), {
		externalId: pollingMode()?referenceFor(deploymentNamespace(),registration.id):registration.event_id,
		registrationId: registration.id,
		environment: deploymentNamespace(),
	});
	if (!checked.ok) {
		throw new ProviderHttpError({
			kind: "ambiguous",
			status: 0,
			code: "unexpected_create_payment",
			detail: checked.error,
		});
	}
	const payment = checked.payment;
	if (payment.status === "expired" || payment.status === "cancelled") {
		// A replay of a session we are allowed to replace. Nothing is persisted
		// here: the caller records the terminal identity in its own write, so a
		// lost response cannot leave a half-cleared row.
		return { kind: "terminal", paymentId: payment.id, status: payment.status };
	}
	if (payment.status === "paid") {
		// Money is in. Never open a replacement for a paid session; the webhook,
		// the poll or the transition will settle it.
		return { kind: "paid", paymentId: payment.id };
	}
	if (payment.status !== "pending") {
		throw new ProviderHttpError({
			kind: "ambiguous",
			status: 0,
			code: "unexpected_create_payment",
			detail: "The payment gateway returned a payment that is not a fresh pending session",
		});
	}

	const live = parseData(registration.payment_data);
	const data = {
		...live,
		provider: PAYGATE_PROVIDER,
		paymentId: String(payment.id),
		...(config.stagingPilot ? {infiniaPilot: true} : {}),
		providerStatus: "pending",
		requestedAmountPaise: Number(payment.requestedAmountPaise) || expectedRequestedPaise(Number(body.amount)),
		charges: payment.charges,
		payableAmountPaise: Number(payment.payableAmountPaise) || 0,
		payableAmount: Number(payment.payableAmount) || 0,
		upiUri: String(payment.upiUri ?? ""),
		transactionNote: String(payment.transactionNote ?? ""),
		expiresAt: String(payment.expiresAt ?? ""),
		createdAt: String(payment.createdAt ?? ""),
		idempotencyKey: options.idempotencyKey,
		// No longer unverified: this session is the provider's own answer. The
		// attempt record is cleared in the same write, atomically with the id.
		createAttempt: undefined,
		attemptReview: undefined,
		sessionUnverified: false,
		lastSyncedAt: new Date().toISOString(),
	};

	return withTransaction(async () => {
		const current = await query<PaymentRegistration>(
			"SELECT * FROM registrations WHERE id = ?", [registration.id],
		);
		const row = current.rows[0];
		if (!row) return null;
		const currentData = parseData(row.payment_data);
		if (currentData.paymentId && currentData.paymentId !== payment.id) return null;
		if (row.registration_status === "cancelled" && currentData.eventCancelledAt &&
		    !currentData.paymentId && (currentData.providerStatus === "not_initialized" || currentData.providerStatus === "unverified")) {
			await query("UPDATE registrations SET payment_data = ? WHERE id = ?", [
				JSON.stringify({ ...currentData, paymentId: payment.id, providerStatus: "pending", expiresAt: data.expiresAt }),
				registration.id,
			]);
		}
		if (row.registration_status !== "pending" || row.payment_status !== "pending" ||
		    currentData.providerStatus === "paid" || currentData.providerStatus === "expired" || currentData.providerStatus === "cancelled") return null;
		// Preserve the durable replacement identity: the caller's `data` may
		// predate a concurrent terminal write, and clearing `previousPaymentId`
		// here would make the *next* retry reuse the dead session's key.
		const merged = {
			...currentData,
			...data,
			previousPaymentId: currentData.previousPaymentId ?? (data as Record<string, unknown>).previousPaymentId,
			supersededPaymentIds: currentData.supersededPaymentIds ?? (data as Record<string, unknown>).supersededPaymentIds,
			eventIds: currentData.eventIds,
		};
		await query("UPDATE registrations SET payment_data = ? WHERE id = ?", [JSON.stringify(merged), registration.id]);
		return { kind: "created" as const, paymentId: payment.id, data: merged };
	});
}

function paymentNoLongerAvailable(): InitiateResult {
	return { ok: false, status: 409, code: "PAYMENT_NOT_AVAILABLE", error: "This registration is no longer awaiting payment" };
}

/**
 * Start (or resume) a payment for a pending registration.
 *
 * Guards, in order: the registration exists and belongs to the caller, it is
 * still pending, the amount is a whole rupee, and PayGate is configured.
 */
export async function startPayment(
	registrationId: string,
	userId: string,
	fetchImpl: typeof fetch = fetch,
): Promise<InitiateResult> {
	const found = await query<PaymentRegistration>("SELECT * FROM registrations WHERE id = ?", [
		registrationId,
	]);
	const registration = found.rows[0];

	// 404 for a foreign registration: an id is not a capability.
	if (!registration || registration.user_id !== userId) {
		return { ok: false, status: 404, code: "REGISTRATION_NOT_FOUND", error: "Registration not found" };
	}

	const data = parseData(registration.payment_data);

	if (registration.payment_status === "paid") {
		return sessionFrom(registration, data, { providerStatus: "paid", alreadyPaid: true });
	}

	if (registration.registration_status !== "pending" || registration.payment_status !== "pending") {
		return {
			ok: false,
			status: 409,
			code: "PAYMENT_NOT_AVAILABLE",
			error: "This registration is not awaiting payment",
		};
	}

	const event = await query<{ status: string; is_deleted: number }>(
		"SELECT status, is_deleted FROM events WHERE id = ?", [registration.event_id],
	);
	if (!event.rows[0] || event.rows[0].status === "cancelled" || event.rows[0].is_deleted) {
		return paymentNoLongerAvailable();
	}

	if(await checkoutBlocked(registration.event_id)) return {ok:false,status:409,code:'CHECKOUT_PAUSED',error:'Checkout paused. If you sent payment, do not pay again. Check payment status.'};
	const finalPaise = finalFeePaise(registration);
	if (finalPaise <= 0) {
		return {
			ok: false,
			status: 409,
			code: "PAYMENT_NOT_REQUIRED",
			error: "This registration does not require payment",
		};
	}
	if (finalPaise % 100 !== 0) {
		return {
			ok: false,
			status: 400,
			code: "PAYGATE_WHOLE_RUPEE_REQUIRED",
			error: "The payment gateway requires a whole-rupee final amount",
		};
	}

	const config = getConfig();
	if (!paymentConfigured(config) || (config.festivalMerchant && (await getEdition(registration.event_id))?.id !== edition) || (config.stagingPilot && registration.event_id !== "infinia-3-staging")) {
		return {
			ok: false,
			status: 503,
			code: "PAYGATE_NOT_AVAILABLE",
			error: "UPI payment is temporarily unavailable for this event",
		};
	}

	// A provider session already reported paid is settling; opening another
	// would create a second charge opportunity. Let the transition finish it.
	if (String(data.providerStatus) === "paid") {
		return awaitingConfirmation();
	}

	// Resume a live session rather than creating a second charge.
	if (data.paymentId && data.providerStatus === "pending" && String(data.upiUri ?? "")) {
		return sessionFrom(registration, data, { providerStatus: "pending", alreadyPaid: false });
	}

	// A previous attempt whose outcome is unknown. It blocks any *different*
	// request and is otherwise replayed exactly (see `recoverAttempt`).
	const attempt = createAttemptOf(data);
	if (attempt) {
		const recovery = await recoverAttempt(registration, data, attempt, fetchImpl);
		if ("ok" in recovery) return recovery;
		return createFresh(recovery, parseData(recovery.payment_data), fetchImpl);
	}
	return createFresh(registration, data, fetchImpl);
}

/** The 409 a user sees when the provider already has their money. */
function awaitingConfirmation(): InitiateResult {
	return {
		ok: false,
		status: 409,
		code: "PAYMENT_AWAITING_CONFIRMATION",
		error: "This payment has been made and is being confirmed. Do not pay again.",
		unverified: false,
	};
}

/** Persist a session transition only against the exact snapshot we read.
 * A lost race must never authorize another provider POST. */
async function saveSession(registration: PaymentRegistration, data: Record<string, unknown>) {
	const raw = JSON.stringify(data);
	const saved = await query(
		`UPDATE registrations SET payment_data = ? WHERE id = ?
		  AND registration_status = 'pending' AND payment_status = 'pending'
		  AND payment_data IS ? RETURNING id`,
		[raw, registration.id, registration.payment_data],
	);
	return saved.rows.length ? { ...registration, payment_data: raw } : null;
}

async function rememberTerminalSession(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	paymentId: string,
	status: "expired" | "cancelled",
) {
	const superseded = Array.isArray(data.supersededPaymentIds)
		? (data.supersededPaymentIds as unknown[]).map(String)
		: [];
	if (!superseded.includes(paymentId)) superseded.push(paymentId);
	const cleared = {
		...data,
		provider: PAYGATE_PROVIDER,
		providerStatus: "not_initialized",
		previousPaymentId: paymentId,
		paymentId: undefined,
		charges: undefined,
		payableAmountPaise: undefined,
		payableAmount: undefined,
		upiUri: undefined,
		createAttempt: undefined,
		attemptReview: undefined,
		sessionUnverified: false,
		lastSupersededStatus: status,
		supersededPaymentIds: superseded.slice(-10),
		lastSyncedAt: new Date().toISOString(),
	};
	return saveSession(registration, cleared);
}

/** Record a paid session so no later retry opens a replacement. */
async function rememberPaidSession(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	paymentId: string,
) {
	const paid = {
		...data,
		provider: PAYGATE_PROVIDER,
		providerStatus: "paid",
		paymentId,
		createAttempt: undefined,
		attemptReview: undefined,
		sessionUnverified: false,
		lastSyncedAt: new Date().toISOString(),
	};
	return saveSession(registration, paid);
}

/**
 * Create a session, replacing a terminal one exactly once.
 *
 * In polling mode the immutable UUID and request are durably saved before POST;
 * a competing caller must re-read the saved attempt. In legacy mode only,
 * the key is derived from the durable `previousPaymentId`, so:
 *   - an ambiguous create replays the same key and cannot double-charge;
 *   - concurrent retries compute the same key and the provider returns one
 *     session to both;
 *   - after an authoritative terminal disposition the key changes once, so the
 *     provider opens a new session instead of replaying the dead one.
 */
async function createFresh(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	fetchImpl: typeof fetch,
): Promise<InitiateResult> {
	const body = buildCreateBody(registration);
	let previous = String(data.previousPaymentId ?? "");

	for (let index = 0; index < 2; index += 1) {
		const key = pollingMode()? crypto.randomUUID():idempotencyKeyFor(body, previous);
		if(pollingMode()) {
			const saved=await saveSession(registration,{...data,polling:true,...(getConfig().stagingPilot ? {infiniaPilot:true} : {}),createAttempt:{idempotencyKey:key,request:body,requestedAt:new Date().toISOString()},providerStatus:'unverified',sessionUnverified:true});
			if(!saved)return paymentNoLongerAvailable();
			registration=saved;
		}
		let outcome: CreateOutcome | null;
		try {
			outcome = await createAtProvider(registration, body, { idempotencyKey: key, fetchImpl });
		} catch (error) {
			return await creationFailure(registration, body, key, error);
		}
		if (!outcome) return paymentNoLongerAvailable();
		if (outcome.kind === "created") {
			return sessionFrom(
				{ ...registration, payment_data: JSON.stringify(outcome.data) },
				outcome.data,
				{ providerStatus: "pending", alreadyPaid: false },
			);
		}
		if (outcome.kind === "paid") {
			if (!await rememberPaidSession(registration, data, outcome.paymentId)) return paymentNoLongerAvailable();
			return awaitingConfirmation();
		}
		// The key replayed a terminal session (the row was marked expired by an
		// earlier event and the key predates the replacement). Record it and try
		// once with the new identity.
		const saved = await rememberTerminalSession(
			registration,
			data,
			outcome.paymentId,
			outcome.status,
		);
		if (!saved) return paymentNoLongerAvailable();
		registration = saved;
		data = parseData(saved.payment_data);
		previous = outcome.paymentId;
	}

	// The provider replayed a terminal session even after one replacement. Do
	// not loop or open anything else: a person has to look at it.
	return {
		ok: false,
		status: 503,
		code: "PAYGATE_NOT_AVAILABLE",
		error: "UPI payment is temporarily unavailable for this event",
		operatorReview: true,
	};
}

/**
 * Resolve an earlier attempt whose outcome is unknown.
 *
 * Returns a result when this call is answered by the attempt (a live session,
 * a held-money notice, an operator-review stop), and the updated row only when the
 * provider has given an affirmative disposition that nothing live remains —
 * in which case the caller may safely post a fresh create.
 *
 * Two shapes are handled:
 *
 *   - **id known**: ask the provider about that id. `pending` resumes it,
 *     `paid` waits for the transition, `expired`/`cancelled` clear it.
 *   - **id unknown** (the answer was lost before the body arrived): the only
 *     safe move is to replay the *identical* request with its stored key, which
 *     the provider fingerprints and deduplicates. If the request we would send
 *     now differs — the amount or the attendee changed — nothing is posted:
 *     the attempt may still be live, so it is held for an operator.
 */
async function recoverAttempt(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	attempt: CreateAttempt,
	fetchImpl: typeof fetch,
): Promise<InitiateResult | PaymentRegistration> {
	const body = buildCreateBody(registration);
	if (!sameCreateRequest(body, attempt.request)) {
		return await holdForReview(registration, data, attempt, body);
	}

	const paymentId = String(data.paymentId ?? "");
	if (paymentId) {
		return await verifyKnownSession(registration, data, attempt, paymentId, fetchImpl);
	}

	// No id, identical request: replay it. The provider answers 200 with the
	// original payment when the first attempt landed, or 201 when it did not.
	try {
		const outcome = await createAtProvider(registration, attempt.request, {
			idempotencyKey: attempt.idempotencyKey,
			fetchImpl,
		});
		if (!outcome) return paymentNoLongerAvailable();
		if (outcome.kind === "created") {
			return sessionFrom(
				{ ...registration, payment_data: JSON.stringify(outcome.data) },
				outcome.data,
				{ providerStatus: "pending", alreadyPaid: false },
			);
		}
		if (outcome.kind === "paid") {
			if (!await rememberPaidSession(registration, data, outcome.paymentId)) return paymentNoLongerAvailable();
			return awaitingConfirmation();
		}
		// The stored attempt replayed a terminal session. Clear it so the caller
		// posts one fresh create with the replacement identity.
		const saved = await rememberTerminalSession(
			registration,
			data,
			outcome.paymentId,
			outcome.status,
		);
		return saved ?? paymentNoLongerAvailable();
	} catch (error) {
		const failure = providerFailureOf(error);
		if (failure === "conflict") {
			// The key is held with a different fingerprint. That means an earlier
			// request for this registration is still recorded at the provider and
			// we cannot tell which: never guess, never post a fresh one.
			return await holdForReview(registration, data, attempt, body, "key_reused_with_other_request");
		}
		// Still unknown (ambiguous) or unavailable: the attempt stays exactly as
		// it is, so the next call replays the same immutable pair.
		if (failure === "ambiguous") {
			return await retryPending(registration, data, attempt);
		}
		return await creationFailure(registration, attempt.request, attempt.idempotencyKey, error);
	}
}

/**
 * Ask the provider about an id we hold for an unresolved attempt.
 *
 * `pending` resumes it; `paid` defers to the transition; `expired`/`cancelled`
 * are affirmative dispositions that clear the attempt so a fresh create is
 * safe. Anything else keeps the attempt untouched.
 */
async function verifyKnownSession(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	attempt: CreateAttempt,
	paymentId: string,
	fetchImpl: typeof fetch,
): Promise<InitiateResult | PaymentRegistration> {
	const config = getConfig();
	let raw: Record<string, unknown>;
	try {
		const response = await callProvider(() =>
			fetchImpl(`${config.url}${PAYGATE_STATUS_PATH}/${encodeURIComponent(paymentId)}`, {
				method: "GET",
				headers: { Accept: "application/json", Authorization: `Bearer ${config.apiKey}` },
				signal: AbortSignal.timeout(5_000),
			}),
		);
		raw = await readProviderBody<Record<string, unknown>>(response, {
			operation: "The payment verification request",
			acceptStatus: (status) => status === 200,
		});
	} catch (error) {
		if (providerFailureOf(error) === "validation") {
			// A 404 can mean a scoped key or a retention window, so it is an
			// unknown identity, not an absent payment: the attempt is kept.
			return await retryPending(registration, data, attempt, "identity_unconfirmed");
		}
		throw error;
	}

	const checked = validateProviderPayment(pollingMode()?pollingWire(raw,deploymentNamespace(),registration.id,paymentId):raw, finalFeePaise(registration) / 100, {
		paymentId,
		externalId: pollingMode()?referenceFor(deploymentNamespace(),registration.id):registration.event_id,
		registrationId: registration.id,
		environment: deploymentNamespace(),
	});
	if (!checked.ok || (Number(data.payableAmountPaise) > 0 &&
		Number(data.payableAmountPaise) !== checked.payment.payableAmountPaise)) {
		return retryPending(registration, data, attempt, "identity_unconfirmed");
	}
	const status = checked.payment.status;
	if (status === "pending") {
		const merged = {
			...data,
			providerStatus: "pending",
			charges: data.charges ?? checked.payment.charges,
			payableAmountPaise: checked.payment.payableAmountPaise,
			payableAmount: checked.payment.payableAmount,
			upiUri: checked.payment.upiUri || String(data.upiUri ?? ""),
			expiresAt: String(raw.expires_at ?? data.expiresAt ?? ""),
			createAttempt: undefined,
			attemptReview: undefined,
			sessionUnverified: false,
		};
		const saved = await saveSession(registration, merged);
		if (!saved) return paymentNoLongerAvailable();
		return sessionFrom(saved, merged, {
			providerStatus: "pending",
			alreadyPaid: false,
		});
	}
	if (status === "paid") {
		return awaitingConfirmation();
	}
	if (status !== "expired" && status !== "cancelled") {
		return retryPending(registration, data, attempt, "identity_unconfirmed");
	}
	const saved = await rememberTerminalSession(registration, data, paymentId, status);
	return saved ?? paymentNoLongerAvailable();
}

/**
 * Stop: an unresolved attempt exists and cannot be replayed safely because the
 * request we would send differs from it. The attempt may still be live at the
 * provider, so nothing is posted and the user is not told to pay again.
 */
async function holdForReview(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	attempt: CreateAttempt,
	body: Record<string, unknown>,
	reason = "request_changed",
): Promise<InitiateResult> {
	const review: AttemptReview = {
		reason,
		attemptedAmount: Number(attempt.request.amount ?? 0),
		requestedAmount: Number(body.amount ?? 0),
		since: attempt.requestedAt,
	};
	await saveSession(registration, { ...data, attemptReview: review, attemptReviewAt: new Date().toISOString() });
	return {
		ok: false,
		status: 409,
		code: "PAYGATE_ATTEMPT_REVIEW",
		error:
			"This registration has an earlier payment attempt we could not confirm. An organizer is checking it before you can pay again.",
		unverified: true,
		operatorReview: true,
	};
}

/** The attempt is unchanged and still unresolved: say exactly that. */
async function retryPending(
	registration: PaymentRegistration,
	data: Record<string, unknown>,
	attempt: CreateAttempt,
	reason = "unverified",
): Promise<InitiateResult> {
	await saveSession(registration, {
		...data,
		provider: PAYGATE_PROVIDER,
		providerStatus: "unverified",
		sessionUnverified: true,
		createAttempt: attempt,
		attemptReplays: (Number(data.attemptReplays ?? 0) || 0) + 1,
		lastSyncedAt: new Date().toISOString(),
	});
	return {
		ok: false,
		status: 503,
		code: "PAYGATE_VERIFYING",
		error:
			"We could not confirm the payment session yet. Please try again in a moment and do not pay until the QR code appears.",
		unverified: true,
		operatorReview: reason === "identity_unconfirmed",
	};
}

async function creationFailure(
	registration: PaymentRegistration,
	body: Record<string, unknown>,
	idempotencyKey: string,
	error: unknown,
): Promise<InitiateResult> {
	const failure = providerFailureOf(error);

	if (failure === "ambiguous") {
		// The provider may hold a payment we cannot name. Persist the *exact*
		// attempt (key + DTO) so the next call can replay it idempotently, and
		// keep the registration pending: nothing here may cancel a seat.
		const data = parseData(registration.payment_data);
		const attempt: CreateAttempt = createAttemptOf(data) ?? {
			idempotencyKey,
			request: body,
			requestedAt: new Date().toISOString(),
		};
		// Awaited on purpose: this record is what stops the next attempt from
		// posting something else, so it must be committed before we answer.
		await saveSession(registration, {
			...data,
			provider: PAYGATE_PROVIDER,
			providerStatus: "unverified",
			sessionUnverified: true,
			createAttempt: attempt,
			lastSyncedAt: new Date().toISOString(),
		});
		return {
			ok: false,
			status: 503,
			code: "PAYGATE_VERIFYING",
			error:
				"We could not confirm the payment session yet. Please try again in a moment and do not pay until the QR code appears.",
			unverified: true,
		};
	}

	if (failure === "capacity" || failure === "rate_limited" || failure === "unavailable") {
		return {
			ok: false,
			status: 503,
			code: "PAYGATE_NOT_AVAILABLE",
			error: "UPI payment is temporarily unavailable for this event",
		};
	}
	if (failure === "conflict") {
		return {
			ok: false,
			status: 409,
			code: "PAYGATE_SESSION_CONFLICT",
			error: "A different payment session already exists for this registration",
		};
	}
	// Validation (including a 401 from a rotated key) and anything unrecognised.
	return {
		ok: false,
		status: 502,
		code: "PAYGATE_REQUEST_REFUSED",
		error: "The payment service refused this request",
	};
}

/** Current payment state for a registration the caller owns (or an admin reconciles). */
export async function getPaymentStatus(
	registrationId: string,
	userId: string,
	options: { allowForeign?: boolean } = {},
) {
	const found = await query<PaymentRegistration>("SELECT * FROM registrations WHERE id = ?", [
		registrationId,
	]);
	const registration = found.rows[0];
	if (!registration || (!options.allowForeign && registration.user_id !== userId)) {
		return { ok: false, status: 404, code: "REGISTRATION_NOT_FOUND", error: "Registration not found" } as const;
	}

	const data = parseData(registration.payment_data);
	const amount = finalFeePaise(registration) / 100;
	const status = registration.registration_status ?? "";
	const paymentStatus = registration.payment_status ?? "";

	// Status polling obeys the same fail-closed rule as initiation. Without this,
	// a staging deployment that inherited a live endpoint would still show a
	// pending UPI payment (with a usable `upiUri`) for a flow it refuses to
	// start or apply. When PayGate is not active here, a pending payment is
	// reported as unavailable rather than actionable.
	const paygate = paygateActive() && (!getConfig().stagingPilot || (registration.event_id === "infinia-3-staging" && data.pilotConsent === true)) && !await checkoutBlocked(registration.event_id);
	const pendingHere = status === "pending" && paymentStatus === "pending" && amount > 0;

	const session = sessionFrom(registration, data, {
		providerStatus: String(data.providerStatus ?? ""),
		alreadyPaid: paymentStatus === "paid",
	});
	const eventResult = await query<{ id: string; title: string; date: string; end_date: string | null;
		time_tbc: number; venue: string | null; banner: string | null }>(
		"SELECT id, title, date, end_date, time_tbc, venue, banner FROM events WHERE id = ?", [registration.event_id],
	);
	const event = eventResult.rows[0];

	const refund = await query<{ status: string }>(
		`SELECT CASE
		   WHEN r.payment_status = 'refunded' THEN 'completed'
		   ELSE COALESCE(
		     (SELECT f.status FROM payment_refunds f JOIN payments p ON p.id = f.payment_id
		       WHERE p.registration_id = r.id AND f.status IN ('queued', 'submitted', 'failed')
		       ORDER BY f.created_at DESC LIMIT 1),
		     (SELECT CASE WHEN c.status = 'open' THEN 'requested' ELSE 'awaiting_review' END
		       FROM registration_cancellation_requests c WHERE c.registration_id = r.id AND c.status IN ('open', 'accepted')
		       LIMIT 1),
		     (SELECT 'partially_refunded' FROM payments p WHERE p.registration_id = r.id AND p.refunded_paise > 0 LIMIT 1),
		     ''
		   ) END AS status FROM registrations r WHERE r.id = ?`,
		[registrationId],
	);

	return {
		...session,
		paymentRequired: pendingHere && paygate,
		paygateAvailable: paygate,
		registrationId,
		refundStatus: refund.rows[0]?.status ?? "",
		paymentStatus,
		registrationStatus: status,
		provider: String(data.provider ?? ""),
		ticketId: registration.ticket_id ?? "",
		paymentTicketId: registration.payment_ticket_id ?? "",
		manualReview: data.manualReview === true,
		reviewReason: String(data.reviewReason ?? ""),
		lastSyncedAt: String(data.lastSyncedAt ?? ""),
		paidAt: String(data.paidAt ?? ""),
		attendeeEmail: registration.user_email ?? "",
		attendeePhone: registration.user_phone ?? "",
		upiUri: paygate && pendingHere && session.providerStatus === "pending" ? session.upiUri : "",
		event: event ? {
			id: event.id, title: event.title, date: event.date, endDate: event.end_date ?? "",
			timeTbc: event.time_tbc === 1, venue: event.venue ?? "", bannerUrl: event.banner ? buildFileUrl("events", event.id, event.banner) : "",
		} : null,
	};
}
