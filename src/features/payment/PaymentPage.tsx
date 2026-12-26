import { infiniaQrUrl } from "@/lib/infinia-qr";
import "@/features/infinia/qr.css";
import { Button } from "@/components/ui/button";
import { Progress } from "radix-ui";
import { FlightShell } from "@/features/register/Flight";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  Clock3,
  ExternalLink,
  Loader2,
  LockKeyhole,
  MessageCircle,
  TicketCheck,
  TriangleAlert,
  XCircle,
} from "lucide-react";

import {
  EventVisual,
  PassiveState,
  PaymentProgress,
  PaymentProviderPanel,
  PaymentShell,
} from "@/features/payment/payment-provider-panels";
import { useAuth } from "@/lib/auth-context";
import {
  createOrResumePayment,
  getPaymentSession,
  reconcilePaymentSession,
  type RegistrationPaymentSession,
} from "@/lib/data/payment.client";
import { ApiError } from "@/lib/api-fetch";
import { MOTION_DURATION, MOTION_EASE } from "@/lib/motion";
import {
  LOCAL_PAYMENT_STATUS_POLL_MS,
  providerReconcileDelayMs,
  providerRetryAfterMs,
} from "@/lib/payment-reconciliation";
const MAX_PREPARATION_RETRIES = 4;

const REFUND_STATUS: Record<string, string> = {
  requested: "Refund requested",
  awaiting_review: "Refund awaiting finance review",
  queued: "Refund approved · awaiting repayment",
  submitted: "Refund submitted · awaiting confirmation",
  failed: "Refund attempt failed · finance follow-up pending",
  partially_refunded: "Partial refund recorded",
};

interface PageProps {
  registrationId: string;
  /** The session the route loader already resolved, when signed in. */
  initialSession: RegistrationPaymentSession | null;
  whatsappUrl: string;
  journey?: { planet: number; title: string; pilot?: boolean; simulate?: boolean } | null;
}

function paymentErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const response = (error as { response?: unknown }).response;
    if (response && typeof response === "object") {
      const body = response as Record<string, unknown>;
      if (typeof body.error === "string" && body.error.trim())
        return body.error;
      if (typeof body.message === "string" && body.message.trim())
        return body.message;
    }
  }
  return error instanceof Error && error.message
    ? error.message
    : "We couldn't check the payment right now.";
}

export default function PaymentPage({
  registrationId,
  initialSession,
  whatsappUrl,
  journey,
}: PageProps) {
  const navigate = useNavigate();
  const { status: authStatus, signIn } = useAuth();
  const [session, setSession] = useState<RegistrationPaymentSession | null>(
    initialSession,
  );
  const [loading, setLoading] = useState(!initialSession);
  const [error, setError] = useState<string | null>(null);
  const [preparationRun, setPreparationRun] = useState(0);
  const [willRetry, setWillRetry] = useState(false);
  const reconcileInFlight = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [isMobileUpi, setIsMobileUpi] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrGenerationFailed, setQrGenerationFailed] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [providerCheckDelayed, setProviderCheckDelayed] = useState(false);
  const successWhatsappUrl = whatsappUrl;
  const confirmedHeadingRef = useRef<HTMLHeadingElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    setIsMobileUpi(
      /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent),
    );
  }, []);

  const applyStatus = useCallback((next: RegistrationPaymentSession) => {
    setSession((current) => {
      if (
        current?.registrationId === next.registrationId &&
        current.registrationStatus !== "pending" &&
        next.registrationStatus === "pending"
      )
        return current;
      if (
        current?.registrationId === next.registrationId &&
        current.providerStatus === "paid" &&
        next.registrationStatus === "pending"
      )
        return { ...next, providerStatus: "paid", upiUri: "" };
      return next;
    });
  }, []);

  const reconcilePayment = useCallback(
    async (surfaceError = false, simulate = false) => {
      if (
        !registrationId ||
        authStatus !== "authenticated" ||
        reconcileInFlight.current
      )
        return;
      reconcileInFlight.current = true;
      setReconciling(true);
      try {
        const next = await reconcilePaymentSession(registrationId, simulate);
        applyStatus(next);
        setProviderCheckDelayed(!next.providerReachable);
        if (next.providerReachable) setError(null);
      } catch (requestError) {
        setProviderCheckDelayed(true);
        if (surfaceError) setError(paymentErrorMessage(requestError));
      } finally {
        reconcileInFlight.current = false;
        setReconciling(false);
      }
    },
    [applyStatus, authStatus, registrationId],
  );

  useEffect(() => {
    if (authStatus === "loading") return;
    // Keep the loader's session on screen while preparation resumes in the
    // background; resetting here would blank a confirmed payment to a spinner.
    if (!registrationId || authStatus !== "authenticated") {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let timer = 0;
    let inFlight = false;
    let failures = 0;
    let deadline = Date.now();

    const schedule = () => {
      window.clearTimeout(timer);
      if (
        document.visibilityState === "visible" &&
        !controller.signal.aborted
      ) {
        timer = window.setTimeout(
          () => void prepare(),
          Math.max(0, deadline - Date.now()),
        );
      }
    };

    const prepare = async () => {
      if (
        inFlight ||
        controller.signal.aborted ||
        document.visibilityState !== "visible"
      )
        return;
      inFlight = true;
      setLoading(true);
      try {
        setSession(
          await createOrResumePayment(registrationId, controller.signal),
        );
        setWillRetry(false);
        setError(null);
        deadline = Infinity;
      } catch (requestError) {
        if (controller.signal.aborted) return;
        const status =
          requestError instanceof ApiError ? requestError.status : 0;
        if (status === 409) {
          const current = await getPaymentSession(
            registrationId,
            controller.signal,
          ).catch(() => null);
          if (controller.signal.aborted) return;
          const providerPaid =
            requestError instanceof ApiError &&
            requestError.code === "PAYMENT_AWAITING_CONFIRMATION";
          if (
            current &&
            (current.registrationStatus !== "pending" || providerPaid)
          ) {
            setSession(
              providerPaid && current.registrationStatus === "pending"
                ? { ...current, providerStatus: "paid", upiUri: "" }
                : current,
            );
            setError(null);
            setWillRetry(false);
            deadline = Infinity;
            return;
          }
        }
        const retry =
          (status === 0 || status === 429 || status >= 500) &&
          failures < MAX_PREPARATION_RETRIES;
        setError(paymentErrorMessage(requestError));
        setWillRetry(retry);
        if (retry) {
          deadline =
            Date.now() +
            providerRetryAfterMs(
              requestError,
              providerReconcileDelayMs(failures),
            );
          failures += 1;
          schedule();
        } else deadline = Infinity;
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    const onVisibility = () => {
      if (Number.isFinite(deadline)) schedule();
    };
    setWillRetry(false);
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [authStatus, preparationRun, registrationId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const paymentPending = session?.registrationStatus === "pending";
  useEffect(() => {
    if (!paymentPending) return;
    const controller = new AbortController();
    let inFlight = false;
    const poll = async () => {
      if (
        inFlight ||
        controller.signal.aborted ||
        document.visibilityState !== "visible"
      )
        return;
      inFlight = true;
      try {
        const next = await getPaymentSession(registrationId, controller.signal);
        if (!controller.signal.aborted) applyStatus(next);
      } finally {
        inFlight = false;
      }
    };
    const pollLocal = () => {
      void poll().catch(() => {
        /* A failed read leaves the current status in place. */
      });
    };
    const timer = window.setInterval(pollLocal, LOCAL_PAYMENT_STATUS_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      pollLocal();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [applyStatus, paymentPending, registrationId]);

  // Provider reconciliation is a fallback, not the primary status channel.
  // It starts slowly, backs off to once per minute, and honors provider 429 hints.
  useEffect(() => {
    if (!paymentPending || authStatus !== "authenticated") return;
    let disposed = false;
    let timer = 0;
    let attempt = 0;

    const schedule = (overrideDelay?: number) => {
      const delay = overrideDelay ?? providerReconcileDelayMs(attempt);
      timer = window.setTimeout(async () => {
        if (disposed) return;
        if (document.visibilityState !== "visible") {
          schedule(providerReconcileDelayMs(attempt));
          return;
        }
        if (reconcileInFlight.current) {
          schedule();
          return;
        }
        reconcileInFlight.current = true;
        setReconciling(true);
        try {
          const next = await reconcilePaymentSession(registrationId);
          if (disposed) return;
          applyStatus(next);
          setProviderCheckDelayed(!next.providerReachable);
          attempt += 1;
          schedule();
        } catch (requestError) {
          if (disposed) return;
          setProviderCheckDelayed(true);
          attempt += 1;
          schedule(
            providerRetryAfterMs(
              requestError,
              providerReconcileDelayMs(attempt),
            ),
          );
        } finally {
          reconcileInFlight.current = false;
          if (!disposed) setReconciling(false);
        }
      }, delay);
    };

    schedule();
    return () => {
      disposed = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [applyStatus, authStatus, paymentPending, registrationId]);

  const confirmed =
    session?.registrationStatus === "confirmed" &&
    session?.paymentStatus === "paid" &&
    !(journey && session.manualReview);
  const issuedTicket = confirmed && journey ? session?.ticketId : null;
  useEffect(() => {
    if (!issuedTicket || authStatus !== "authenticated") return;
    void navigate(`/ticket/${encodeURIComponent(issuedTicket)}`, {
      replace: true,
      state: { arrival: issuedTicket },
    });
  }, [issuedTicket, authStatus, navigate]);
  useEffect(() => {
    if (confirmed) confirmedHeadingRef.current?.focus();
  }, [confirmed]);
  const expiresMs = session?.expiresAt
    ? Date.parse(session.expiresAt)
    : Number.NaN;
  const createdMs = session?.createdAt
    ? Date.parse(session.createdAt)
    : Number.NaN;
  const secondsLeft = Number.isFinite(expiresMs)
    ? Math.max(0, Math.ceil((expiresMs - now) / 1000))
    : 0;
  const locallyExpired = Number.isFinite(expiresMs) && secondsLeft <= 0;
  const totalSeconds =
    Number.isFinite(expiresMs) &&
    Number.isFinite(createdMs) &&
    expiresMs > createdMs
      ? Math.max(1, Math.ceil((expiresMs - createdMs) / 1000))
      : 300;
  const remainingPercent = Math.max(
    0,
    Math.min(100, (secondsLeft / totalSeconds) * 100),
  );
  const payable =
    session?.payableAmount ||
    (session?.payableAmountPaise
      ? (session.payableAmountPaise / 100).toFixed(2)
      : "");
  const needsReview =
    session?.manualReview ||
    (session?.registrationStatus === "cancelled" &&
      session?.paymentStatus === "paid");
  const payGateUpiUri =
    session?.provider === "paygate" ? session.upiUri || "" : "";

  useEffect(() => {
    if (session?.provider !== "paygate" || !payGateUpiUri) {
      setQrDataUrl("");
      setQrGenerationFailed(false);
      return;
    }
    let disposed = false;
    setQrDataUrl("");
    setQrGenerationFailed(false);
    const festival = !!journey;
    void import("qrcode")
      .then((QRCode) =>
        festival
          ? infiniaQrUrl(
              QRCode.create(payGateUpiUri, { errorCorrectionLevel: "M" }),
            )
          : QRCode.toDataURL(payGateUpiUri, {
              width: 480,
              margin: 4,
              errorCorrectionLevel: "M",
            }),
      )
      .then((dataUrl) => {
        if (!disposed) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!disposed) {
          setQrGenerationFailed(true);
          setError(
            "The UPI payment is ready but its QR could not be displayed. Open it in a UPI app or retry.",
          );
        }
      });
    return () => {
      disposed = true;
    };
  }, [payGateUpiUri, session?.expiresAt, session?.provider, journey]);

  if (journey && authStatus !== "unauthenticated") {
    const waiting = loading || authStatus === "loading";
    const pending =
      session?.registrationStatus === "pending" &&
      session?.paymentStatus === "pending";
    const canPay =
      !waiting &&
      pending &&
      !needsReview &&
      !locallyExpired &&
      session.providerStatus === "pending" &&
      payGateUpiUri &&
      payable &&
      secondsLeft > 0;
    const lab =
      payGateUpiUri &&
      new URLSearchParams(payGateUpiUri.split("?")[1]).get("pa")?.endsWith("@invalid");
    const simulate = Boolean(canPay && lab && journey.simulate);
    const incomplete =
      !waiting &&
      !needsReview &&
      (!session ||
        (pending && !session.paymentId && session.providerStatus !== "paid"));
    const title = confirmed
      ? "Payment approved"
      : waiting
        ? "Preparing your pass…"
        : incomplete
          ? "Waiting for PayGate."
          : needsReview
            ? "Under review."
            : session?.registrationStatus === "cancelled"
              ? "Reservation closed."
              : canPay
                ? "Pay by UPI"
                : locallyExpired
                  ? "Payment window ended."
                  : "Checking payment.";
    const adjustment = session
      ? (
          (session.payableAmountPaise - session.requestedAmountPaise) /
          100
        ).toFixed(2)
      : "";
    return (
      <FlightShell
        step={confirmed ? 6 : 5}
        planet={journey.planet}
        tip={
          confirmed
            ? issuedTicket
              ? "Here comes your pass…"
              : "Your payment went through. Check My INFINIA for your pass."
            : canPay
              ? lab
                ? simulate ? "Use Simulate payment for this test." : "This is a test QR. Don’t send money."
                : "Pay the exact amount. I’ll watch for it."
              : waiting
                ? "I’m getting your checkout ready."
                : "Already paid? Don’t pay again. Keep your UPI reference."
        }
      >
        <motion.section
          key={title}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flightCheckout"
        >
          <h1 ref={confirmedHeadingRef} tabIndex={-1} aria-live="polite">
            {title}
          </h1>
          {confirmed ? (
            <>
              {session?.ticketId && (
                <Button asChild className="depart">
                  <a href={`/ticket/${encodeURIComponent(session.ticketId)}`}>
                    <TicketCheck />
                    Open my ticket
                  </a>
                </Button>
              )}
              <a
                className={session?.ticketId ? "secondaryLink" : "depart"}
                href="/my-infinia"
              >
                My INFINIA
              </a>
              {successWhatsappUrl && (
                <p>
                  <a href={successWhatsappUrl}>Join event updates</a>
                </p>
              )}
            </>
          ) : (
            <>
              {canPay && (
                <>
                  <div className="flightTotal">
                    ₹
                    {Number(payable).toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <p>
                    ₹{session.amount} pass + ₹{adjustment} for payment matching
                  </p>
                  <div className="codeDock">
                    {qrDataUrl ? (
                      <span className="orbitCode">
                        <img
                          width="226"
                          height="226"
                          src={qrDataUrl}
                          alt={
                            lab
                              ? "Test PayGate QR. No real payment."
                              : "Scan with a UPI app to pay the exact total"
                          }
                        />
                      </span>
                    ) : qrGenerationFailed ? (
                      "Couldn’t display the QR. Check your connection."
                    ) : (
                      "Generating QR…"
                    )}
                    {journey.pilot && !lab && <strong>Real UPI · Staging pass only</strong>}
                    {lab && <strong>Test only · No money moves</strong>}
                  </div>
                  <div className="flightTimer">
                    <Progress.Root
                      value={remainingPercent}
                      max={100}
                      aria-label="Payment time remaining"
                    >
                      <Progress.Indicator
                        style={{
                          transform: `scaleX(${remainingPercent / 100})`,
                        }}
                      />
                    </Progress.Root>
                    <time>
                      {Math.floor(secondsLeft / 60)}:
                      {String(secondsLeft % 60).padStart(2, "0")}
                    </time>
                  </div>
                  {isMobileUpi && !lab && (
                    <a className="depart" href={payGateUpiUri}>
                      Open UPI app ↗
                    </a>
                  )}
                </>
              )}
              {!canPay && !waiting && !incomplete && (
                <p>
                  {needsReview
                    ? "An organiser will check the payment."
                    : session?.registrationStatus === "cancelled"
                      ? "Your reserved place has been released."
                      : "We’ll check any transfer already made. Please don’t pay again."}
                </p>
              )}
              {error && <p role="alert">{error}</p>}
              {providerCheckDelayed && (
                <p>Confirmation is taking longer than usual.</p>
              )}
              {incomplete && (
                <>
                  <p>
                    {willRetry
                      ? "We’ll check again automatically. Please don’t pay yet."
                      : "Resume this checkout to check the original request. If you were debited, don’t pay again."}
                  </p>
                  {!willRetry && (
                    <button
                      type="button"
                      className="depart"
                      onClick={() => {
                        setLoading(true);
                        setPreparationRun((n) => n + 1);
                      }}
                    >
                      Resume checkout
                    </button>
                  )}
                </>
              )}
              {pending && !waiting && !incomplete && (
                <Button
                  className="depart"
                  type="button"
                  disabled={reconciling}
                  onClick={() => void reconcilePayment(true, simulate)}
                >
                  {reconciling ? "Checking…" : simulate ? "Simulate payment" : "Check payment"}
                </Button>
              )}
              {canPay && (
                <details className="flightSave">
                  <summary>PayGate details</summary>
                  <p>{session.providerDisplayName}</p>
                  <p>{session.transactionNote}</p>
                </details>
              )}
              {!waiting && !canPay && (
                <p>
                  <a href="/my-infinia">View status in My INFINIA →</a> ·{" "}
                  <a href="/contact">Get help</a>
                </p>
              )}
            </>
          )}
        </motion.section>
      </FlightShell>
    );
  }

  if (authStatus === "loading" || loading) {
    return (
      <PaymentShell>
        <div className="mx-auto text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-ieee-blue" />
          <p className="mt-4 text-sm font-semibold text-slate-600">
            Preparing your payment…
          </p>
        </div>
      </PaymentShell>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <PaymentShell>
        <section className="mx-auto w-full max-w-lg border-y border-black/12 py-10 text-center sm:py-14">
          <LockKeyhole className="mx-auto h-11 w-11 text-ieee-blue" />
          <h1 className="mt-5 text-2xl font-black">Sign in to continue</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Use the Google account that created this registration.
          </p>
          <button
            type="button"
            onClick={signIn}
            className="mt-7 w-full border-y border-[#00629B] py-4 font-bold text-[#00629B]"
          >
            Sign in with Google
          </button>
        </section>
      </PaymentShell>
    );
  }

  // A loader snapshot may exist before the first provider session does.
  // A temporary create failure is not a retired legacy route. Never mask
  // payment evidence or terminal outcomes with a retry action.
  if (!session || (error && willRetry && !session.provider && !session.paymentId &&
      !needsReview && !confirmed && !locallyExpired && session.providerStatus !== "paid" &&
      (paymentPending || session.paymentStatus === "not_required"))) {
    return (
      <PassiveState
        icon={<TriangleAlert className="h-8 w-8" />}
        title="Payment preparation delayed"
        description={`${error || "We couldn’t prepare this payment."}${willRetry ? " We’ll check again automatically." : ""}`}
        action={
          <button
            type="button"
            className="mt-5 rounded border px-4 py-2 font-semibold"
            onClick={() => {
              setLoading(true);
              setPreparationRun((run) => run + 1);
            }}
          >
            Retry payment check
          </button>
        }
      />
    );
  }

  if (confirmed) {
    return (
      <PaymentShell>
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto w-full max-w-xl border-y border-emerald-300 py-10 text-center sm:py-14"
        >
          <PaymentProgress complete />
          <motion.div
            initial={{ scale: 0.45, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { type: "spring", stiffness: 190, damping: 15 }
            }
            className="relative mx-auto mt-10 flex h-24 w-24 items-center justify-center"
          >
            <motion.div
              initial={{ scale: 0.7, opacity: 0.45 }}
              animate={{ scale: 1.7, opacity: 0 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 1.15 }}
              className="absolute inset-0 rounded-full bg-emerald-200"
            />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-100">
              <CheckCircle2 className="h-11 w-11" />
            </div>
          </motion.div>
          <motion.h1
            ref={confirmedHeadingRef}
            tabIndex={-1}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reduceMotion ? 0 : MOTION_DURATION.ui,
              ease: MOTION_EASE,
              delay: reduceMotion ? 0 : 0.18,
            }}
            className="mt-7 text-3xl font-black tracking-tight outline-none"
          >
            Payment confirmed
          </motion.h1>
          {REFUND_STATUS[session.refundStatus] && (
            <p
              className="mt-3 text-sm font-semibold text-slate-700"
              role="status"
            >
              {REFUND_STATUS[session.refundStatus]}
            </p>
          )}
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-600">
            Your place is confirmed. Find your ticket and receipt in My Events.
          </p>
          <div className="mx-auto mt-8 grid w-full max-w-md gap-3 px-4 sm:px-0">
            {successWhatsappUrl && (
              <a
                href={successWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#25D366] px-5 py-4 text-base font-black text-white shadow-lg shadow-emerald-200/70 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2"
              >
                <MessageCircle className="h-5 w-5" />
                Join WhatsApp group
                <ExternalLink className="h-4 w-4 opacity-80 transition-transform group-hover:translate-x-0.5" />
              </a>
            )}
            {session.ticketId && (
              <button
                type="button"
                onClick={() =>
                  navigate(`/ticket/${session.ticketId}`, { replace: true })
                }
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50"
              >
                <TicketCheck className="h-4 w-4" />
                View ticket
              </button>
            )}
          </div>
        </motion.section>
      </PaymentShell>
    );
  }

  if (session.paymentStatus === "refunded") {
    return (
      <PassiveState
        icon={<CheckCircle2 className="h-8 w-8" />}
        title="Refund recorded"
        description="The finance team recorded the full refund. Contact the event organizer if you need help matching it to your account."
      />
    );
  }

  const refundLabel = REFUND_STATUS[session.refundStatus];
  if (session.registrationStatus === "cancelled" && refundLabel) {
    return (
      <PassiveState
        icon={<Clock3 className="h-8 w-8" />}
        title={refundLabel}
        description="Your registration was cancelled. Keep your payment reference and contact the event organizer for help with the refund."
      />
    );
  }

  if (session.registrationStatus === "cancelled") {
    return (
      <PassiveState
        icon={
          needsReview ? (
            <Clock3 className="h-8 w-8 text-amber-500" />
          ) : (
            <XCircle className="h-8 w-8 text-rose-500" />
          )
        }
        title={needsReview ? "Payment under review" : "Payment window ended"}
        description={
          needsReview
            ? "An organizer is reviewing this payment. Please don’t register or pay again."
            : "This payment session has ended and the reserved seat was released."
        }
      />
    );
  }

  if (session.providerStatus === "paid" && paymentPending) {
    return (
      <PassiveState
        icon={<Clock3 className="h-8 w-8" />}
        title="Payment received. Confirming registration"
        description="We’ll keep checking. Keep your UPI reference and contact the organizer if confirmation is delayed. Please avoid a second payment."
      />
    );
  }

  if (locallyExpired) {
    return (
      <PaymentShell>
        <div className="grid w-full items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(400px,500px)] lg:gap-7">
          <EventVisual
            expired
            session={session}
            reduceMotion={Boolean(reduceMotion)}
          />
          <section className="flex flex-col justify-center border-y border-black/12 py-8 text-center sm:py-10">
            <PaymentProgress />
            <Clock3 className="mx-auto mt-10 h-11 w-11 text-amber-500" />
            <h2 className="mt-5 text-2xl font-black">Payment window ended</h2>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-600">
              We’ll keep checking for payments already sent. If you paid, keep
              your UPI reference and contact the event organizer if confirmation
              is delayed. Please avoid a second payment.
            </p>
          </section>
        </div>
      </PaymentShell>
    );
  }

  if (session.provider === "paygate") {
    return (
      <PaymentProviderPanel
        session={session}
        payable={payable}
        payGateUpiUri={payGateUpiUri}
        isMobileUpi={isMobileUpi}
        qrDataUrl={qrDataUrl}
        qrGenerationFailed={qrGenerationFailed}
        providerCheckDelayed={providerCheckDelayed}
        reconciling={reconciling}
        reduceMotion={Boolean(reduceMotion)}
        error={error}
        secondsLeft={secondsLeft}
        remainingPercent={remainingPercent}
        reconcilePayment={reconcilePayment}
      />
    );
  }

  return (
    <PassiveState
      icon={<XCircle className="h-8 w-8 text-rose-500" />}
      title="Legacy payment unavailable"
      description="This registration uses a retired payment route. Please contact the event organizer before making another payment."
    />
  );
}
