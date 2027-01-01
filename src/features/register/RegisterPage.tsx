import { Input } from "@/components/ui/input";
import {Flight,FlightShell,flightStep} from "./Flight";
import {claimError,memberPattern,festivalPhone,registrationLink} from "@/lib/festival-claim";
import "@/features/ticket/journey.css";
import {loadFlightProgress, newFlightProfile, saveFlightProgress} from "@/lib/flight-progress";
import type {publicOffer} from '@/server/festival/booking.server';
import {istInput} from '@/lib/festival';
import { RegistrationPolicies } from "@/components/legal/RegistrationPolicies";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useFetcher, useLocation, useNavigate, useRevalidator } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BadgePercent,
  Check,
  CheckCircle2,
  Clock3,
  CreditCard,
  Loader2,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth-context";
import type { PricingPreview, EventWaitlistResponse, PublicRegistrationEvent } from "@/server/registration/attendee-types";
import type { getRegistrationMemory } from "@/server/registration/status";
import { formatEventTime, formatDate } from "@/lib/dates";
import { PROGRAMMES, SEMESTERS, normalizeProgramme, normalizeSemester, programmeLabel, type ProgrammeCode } from "@/lib/academic-options";
import { evaluateAudienceEligibility } from "@/lib/event-audience";
import { MOTION_DURATION, MOTION_EASE } from "@/lib/motion";
import {
  clearFlightProgress,
  clearRegistrationDraft,
  loadRegistrationDraft,
  loadRegistrationProfile,
  saveRegistrationDraft,
  saveRegistrationProfile,
  type RegistrationProfileMemory,
} from "@/lib/registration-memory";
import { registrationAction, type MyEventRegistration } from "@/lib/registration-state";
import type { FormField } from "@/types";

interface PageProps {
  festival?:Awaited<ReturnType<typeof publicOffer>>|null;
  owner?:string;
  eventId: string;
  initialEvent?: PublicRegistrationEvent | null;
  initialRegistrationState: MyEventRegistration | null;
  initialWaitlist: EventWaitlistResponse | null;
  registrationMemory: Awaited<ReturnType<typeof getRegistrationMemory>> | null;
}

type RegisterActionData =
  | { ok: true; preview?: PricingPreview; state?: unknown; registrationId?: string; ticketId?: string; paymentRequired?: boolean }
  | { ok: false; error: string; code?: string; status?: number };

const fieldClass =
  "w-full border-0 border-b border-black/15 bg-transparent bg-[linear-gradient(#00629B,#00629B)] bg-[length:0_1px] bg-[position:0_100%] bg-no-repeat px-0 py-3 text-base text-[#111315] outline-none transition-[border-color,background-size] duration-200 placeholder:text-black/58 focus:border-transparent focus:bg-[length:100%_1px] focus:ring-0 disabled:text-black/58 lg:text-[15px]";

function BookingProgress({ paid, stage = "details" }: { paid: boolean; stage?: "details" | "payment" | "ticket" }) {
  const reduceMotion = Boolean(useReducedMotion());
  const steps = paid ? ["Details", "Payment", "Ticket"] : ["Details", "Ticket"];
  const stageIndex = paid
    ? { details: 0, payment: 1, ticket: 2 }[stage]
    : stage === "ticket" ? 1 : 0;

  return (
    <ol className="flex items-center gap-2" aria-label="Registration progress">
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === stageIndex ? "step" : undefined}
          className="flex items-center gap-2"
        >
          {index > 0 && (
            <span aria-hidden="true" className="relative h-px w-5 overflow-hidden bg-black/15 sm:w-9">
              {index <= stageIndex && (
                <motion.span
                  initial={reduceMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: reduceMotion ? 0 : MOTION_DURATION.ui, ease: MOTION_EASE }}
                  className="absolute inset-0 origin-left bg-[#00629B]"
                />
              )}
            </span>
          )}
          <div className={`flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] ${index <= stageIndex ? "text-[#00629B]" : "text-black/58"}`}>
            <span className={`grid h-5 w-5 place-items-center rounded-full border text-[9px] ${index < stageIndex ? "border-[#00629B] bg-[#00629B] text-white" : index === stageIndex ? "border-[#00629B]" : "border-black/15"}`}>
              {index < stageIndex ? <Check className="h-3 w-3" /> : index + 1}
            </span>
            <span className="hidden sm:inline">{step}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function FieldLabel({ label, complete = false }: { label: string; complete?: boolean }) {
  const reduceMotion = Boolean(useReducedMotion());
  return (
    <span className="flex items-center gap-2 text-xs font-bold">
      {label}
      <AnimatePresence initial={false}>
        {complete && (
          <motion.span
            initial={reduceMotion ? false : { opacity: 0, scale: 0.75 }}
            animate={reduceMotion ? undefined : { opacity: 1, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.75 }}
            transition={reduceMotion ? { duration: 0 } : { duration: MOTION_DURATION.micro, ease: MOTION_EASE }}
            className="text-emerald-600"
            aria-hidden="true"
          >
            <Check className="h-3.5 w-3.5" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

function AcademicSelectors({ event, programmeCode, branch, semester, onProgrammeCode, onBranch, onSemester, errors = {} }: {
  event: PublicRegistrationEvent; programmeCode: ProgrammeCode | ""; branch: string; semester: string;
  onProgrammeCode: (value: ProgrammeCode | "") => void; onBranch: (value: string) => void; onSemester: (value: string) => void; errors?: Record<string, string>;
}) {
  const restrictedProgrammes = event.eligibleProgrammes.length > 0;
  const restrictedSemesters = event.eligibleSemesters.length > 0;
  const programmeOptions = restrictedProgrammes ? PROGRAMMES.filter((item) => event.eligibleProgrammes.includes(item.code)) : PROGRAMMES;
  const semesterOptions = restrictedSemesters ? SEMESTERS.filter((item) => event.eligibleSemesters.includes(item.code)) : SEMESTERS;
  return <><div><FieldLabel label={`Programme or branch${restrictedProgrammes ? " *" : ""}`} complete={Boolean(programmeCode) && !errors.branch} /><select id="registration-programme" aria-label={`Programme or branch${restrictedProgrammes ? " *" : ""}`} value={programmeCode} onChange={(e) => { const value = e.target.value as ProgrammeCode | ""; onProgrammeCode(value); if (value && value !== "OTHER") onBranch(programmeLabel(value)); else if (value === "") onBranch(""); }} className={`${fieldClass} ${errors.branch ? "border-rose-500" : ""}`}><option value="">{restrictedProgrammes ? "Select your programme" : "Select programme (optional)"}</option>{programmeOptions.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>{programmeCode === "OTHER" && <input id="registration-programme-other" aria-label="Enter your programme or department" value={branch} onChange={(e) => onBranch(e.target.value)} className={`${fieldClass} mt-2 ${errors.branch ? "border-rose-500" : ""}`} placeholder="Enter your programme or department" />}{errors.branch && <span className="mt-1.5 block text-xs text-rose-600">{errors.branch}</span>}</div>
  <label><FieldLabel label={`Semester${restrictedSemesters ? " *" : ""}`} complete={Boolean(normalizeSemester(semester)) && !errors.semester} /><select aria-label={`Semester${restrictedSemesters ? " *" : ""}`} value={normalizeSemester(semester) || ""} onChange={(e) => onSemester(e.target.value)} className={`${fieldClass} ${errors.semester ? "border-rose-500" : ""}`}><option value="">{restrictedSemesters ? "Select your semester" : "Select semester (optional)"}</option>{semesterOptions.map((item) => <option key={item.code} value={item.code}>{item.code} · Year {item.year}</option>)}</select>{errors.semester && <span className="mt-1.5 block text-xs text-rose-600">{errors.semester}</span>}</label></>;
}

function DynamicField({ field, value, onChange, error }: {
  field: FormField;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const classes = `${fieldClass} ${error ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : ""}`;
  const common = { id: field.id, value, required: field.required, "aria-invalid": !!error };
  if (["text", "email", "phone"].includes(field.type)) {
    const type = field.type === "phone" ? "tel" : field.type;
    return <input {...common} type={type} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={classes} />;
  }
  if (field.type === "textarea") {
    return <textarea {...common} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={`${classes} min-h-28 resize-y`} />;
  }
  if (field.type === "number" || field.type === "date") {
    return <input {...common} type={field.type} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={classes} />;
  }
  if (field.type === "select") {
    return (
      <select {...common} onChange={(e) => onChange(e.target.value)} className={classes}>
        <option value="">Select an option</option>
        {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    );
  }
  if (field.type === "checkbox") {
    return (
      <label className="flex cursor-pointer items-start gap-3 border-y border-black/12 py-4">
        <input id={field.id} type="checkbox" checked={value === "true"} onChange={(e) => onChange(e.target.checked ? "true" : "false")} className="mt-0.5 h-4 w-4 accent-[#00629B]" />
        <span className="text-sm leading-6 text-slate-700">{field.label}</span>
      </label>
    );
  }
  if (field.type === "radio" || field.type === "boolean") {
    const options = field.type === "boolean" ? ["Yes", "No"] : field.options || [];
    return (
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={field.label}>
        {options.map((option) => {
          const normalized = field.type === "boolean" ? option.toLowerCase() : option;
          return (
            <label key={option} className={`flex cursor-pointer items-center gap-3 border px-4 py-3 text-sm font-medium transition ${value === normalized ? "border-[#111315] bg-[#111315] text-white" : "border-black/15 text-[#111315]"}`}>
              <input type="radio" name={`field-${field.id}`} value={normalized} checked={value === normalized} onChange={() => onChange(normalized)} className="accent-[#00629B]" />
              {option}
            </label>
          );
        })}
      </div>
    );
  }
  return <input {...common} type="text" placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={classes} />;
}

function StatusCard({ event, state }: {
  event: PublicRegistrationEvent;
  state: MyEventRegistration;
}) {
  const action = registrationAction(state, event.registrationOpen);
  const isPast = state.eventEnded;
  if (action === "review") {
    return (
      <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="border-y border-amber-300 py-8">
        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-700">Registration status</p>
        <Clock3 className="mt-6 h-8 w-8 text-amber-600" />
        <h2 className="mt-5 text-4xl font-semibold tracking-[-0.055em]">Payment under review</h2>
        <p className="mt-3 max-w-xl text-sm leading-6 text-black/58">An organiser needs to review this payment before a ticket can be issued. Please don&apos;t register or pay again.</p>
      </motion.section>
    );
  }
  if (action === "payment") {
    return (
      <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="border-y border-[#00629B]/35 py-8">
        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Registration status</p>
        <h2 className="mt-4 text-4xl font-semibold tracking-[-0.055em]">Payment pending</h2>
        <p className="mt-3 max-w-xl text-sm leading-6 text-black/58">Payment is the only step left. Continue the existing registration instead of starting again.</p>
        <Link viewTransition to={`/payment/${state.registrationId}`} className="group mt-7 flex max-w-md items-center justify-between border-y border-[#00629B] py-4 text-lg font-bold text-[#00629B]">Continue payment</Link>
      </motion.section>
    );
  }
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="border-y border-emerald-300 py-8">
      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-700">Registration status</p>
      <div className="mt-5 flex items-center gap-2 text-sm font-bold text-emerald-700"><CheckCircle2 className="h-5 w-5" /> You&apos;re registered</div>
      <h2 className="mt-4 text-4xl font-semibold tracking-[-0.055em]">Your place is confirmed.</h2>
      <p className="mt-3 max-w-xl text-sm leading-6 text-black/58">{isPast ? "This event has ended, but your ticket and receipt remain available." : "Keep your ticket ready for check-in."}</p>
      <div className="mt-7 flex flex-wrap items-center gap-5">
        <Link viewTransition to={`/ticket/${state.ticketId}`} className="group inline-flex items-center gap-3 font-bold text-[#00629B]">View ticket</Link>
        {state.receiptAvailable && <a href={`/registrations/${state.registrationId}/receipt.pdf`} download className="text-sm font-bold text-black/58 hover:text-[#00629B]">Download receipt</a>}
      </div>
    </motion.section>
  );
}

export default function RegisterPage({ festival,owner,eventId, initialEvent, initialRegistrationState, initialWaitlist, registrationMemory }: PageProps) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const reduceMotion = Boolean(useReducedMotion());
  const { user, status: authStatus, signIn } = useAuth();
  // The event always arrives from the route loader; there is no client fetch
  // fallback any more, so these are constants, not state.
  const event: PublicRegistrationEvent | null = initialEvent ?? null;
  const loading = !initialEvent;
  const error: string | null = null;
  const [submitting, setSubmitting] = useState(false);
  const [registrationState, setRegistrationState] = useState<MyEventRegistration | null>(initialRegistrationState);
  const registrationStateLoading = false;
  const [waitlistState, setWaitlistState] = useState<EventWaitlistResponse | null>(initialWaitlist);
  const waitlistLoading = false;
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [memoryReady, setMemoryReady] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [college, setCollege] = useState("");
  const [programmeCode, setProgrammeCode] = useState<ProgrammeCode | "">("");
  const [branch, setBranch] = useState("");
  const [semester, setSemester] = useState("");
  const [isIeeeMember, setIsIeeeMember] = useState(false);
  const [ieeeMembershipId, setIeeeMembershipId] = useState("");
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const { search } = useLocation();
  const [referral,setReferral]=useState("");
  const [workshop,choose]=useState('');
  const [flightStepIndex, setFlightStepIndex] = useState(0);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState("");
  const [pricingPreview, setPricingPreview] = useState<PricingPreview | null>(null);
  const [couponApplying, setCouponApplying] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkBooking, setCheckBooking] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!event) return;
    setCustomFields((current) => {
      const next = { ...current };
      for (const field of event.formFields || []) {
        if (next[field.id] === undefined) next[field.id] = field.defaultValue || (field.type === "checkbox" ? "false" : "");
      }
      return next;
    });
  }, [event]);

  const memoryAppliedRef = useRef(false);
  useEffect(() => {
    if (!user?.id || !event || (festival && owner !== user.id)) {
      setMemoryReady(false);
      return;
    }
    // Once only: this route revalidates after every preview/waitlist action,
    // and re-applying the remembered profile would wipe fields typed since.
    if (memoryAppliedRef.current) return;
    memoryAppliedRef.current = true;
    let active = true;
    const localProfile = loadRegistrationProfile(user.id);
    const saved = festival ? loadFlightProgress(user.id, event.id, festival) : null;
    const draft = festival ? null : loadRegistrationDraft(user.id, event.id);

    const apply = (profile: RegistrationProfileMemory) => {
      if (!active) return;
      const source = saved ?? draft ?? (festival ? newFlightProfile(user.name) : profile);
      setName(festival ? source.name : source.name || user.name || "");
      setPhone(source.phone);
      setCollege(source.college);
      const rememberedProgramme = normalizeProgramme(source.branch);
      setProgrammeCode(saved?.programmeCode ?? (rememberedProgramme || (source.branch.trim() ? "OTHER" : "")));
      setBranch(saved?.branch ?? (rememberedProgramme && rememberedProgramme !== "OTHER" ? programmeLabel(rememberedProgramme) : source.branch));
      setSemester(normalizeSemester(source.semester) || source.semester);
      setIsIeeeMember(!festival && (draft ?? profile).isIeeeMember);
      setIeeeMembershipId(festival ? saved?.ieeeMembershipId ?? "" : source.ieeeMembershipId);
      if (festival) {
        const params = new URLSearchParams(search);
        const requested = festival.choices.find(t => t.session_id === params.get("workshop") && t.availability !== "Full");
        setReferral(params.get("ref")?.trim().toUpperCase().slice(0,32) || saved?.referral || "");
        choose(requested?.session_id || saved?.workshop || "");
      }
      if (saved) {
        setFlightStepIndex(saved.step);
        setCustomFields(current => Object.fromEntries(event.formFields.map(({id}) => [id, saved.customFields[id] ?? current[id] ?? ""])));
      }
      if (draft) setCustomFields((current) => ({ ...current, ...draft.customFields }));
      setMemoryReady(true);
    };

    apply(registrationMemory?.found ? registrationMemory.profile : localProfile);

    return () => { active = false; };
  }, [event, user?.id, user?.name, registrationMemory, festival, owner, search]);

  // Compare against the hydrated form: merely opening a page must not write
  // contact details, renew the expiry or overwrite another tab's edits.
  const lastFlight = useRef<string | null>(null);
  useEffect(() => {
    if (!festival || !event || !user?.id || user.id !== owner) return;
    if (initialRegistrationState?.found) {
      clearFlightProgress(user.id, event.id);
      return;
    }
    if (!memoryReady) return;
    const fields = { name, phone, college, branch, programmeCode, semester, workshop, ieeeMembershipId, referral,
      customFields, step: flightStepIndex, revision: festival.revision };
    const next = JSON.stringify(fields);
    if (lastFlight.current !== null && lastFlight.current !== next) saveFlightProgress(user.id, event.id, fields);
    lastFlight.current = next;
  }, [festival, event, user?.id, owner, initialRegistrationState?.found, memoryReady, name, phone, college,
      branch, programmeCode, semester, workshop, ieeeMembershipId, referral, customFields, flightStepIndex]);

  useEffect(() => {
    if (festival || !memoryReady || !user?.id || !event) return;
    const timer = window.setTimeout(() => {
      const profile: RegistrationProfileMemory = { name, phone, college, branch: programmeCode && programmeCode !== "OTHER" ? programmeLabel(programmeCode) : branch, semester: normalizeSemester(semester) || semester, isIeeeMember, ieeeMembershipId };
      saveRegistrationProfile(user.id, profile);
      saveRegistrationDraft(user.id, event.id, { ...profile, customFields });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [festival,branch, college, customFields, event, ieeeMembershipId, isIeeeMember, memoryReady, name, phone, programmeCode, semester, user?.id]);

  // Keep local copies in step with the loader after revalidation (a waitlist
  // command revalidates this route; the new props carry the new state).
  useEffect(() => { setRegistrationState(initialRegistrationState); }, [initialRegistrationState]);
  useEffect(() => { setWaitlistState(initialWaitlist); }, [initialWaitlist]);

  const email = user?.email || "";
  const occupiedSeats = (event?.registeredCount || 0) + (event?.waitlistReservedCount || 0);
  const capacityFull = festival?.full ?? (!!event?.maxCapacity && occupiedSeats >= event.maxCapacity);
  const hasWaitlistOffer = waitlistState?.state?.status === "offered";
  const action = useMemo(
    () => registrationAction(registrationState, !!event?.registrationOpen && (!capacityFull || hasWaitlistOffer)),
    [capacityFull, event?.registrationOpen, hasWaitlistOffer, registrationState],
  );

  // Pricing previews are action submissions to this route. The server applies
  // the coupon-attempt budget and decides the membership discount from the
  // verified membership on the account, never from the form.
  const previewFetcher = useFetcher<RegisterActionData>();
  // Fetcher actions revalidate this route, which produces a new `event` object
  // and would re-fire the preview effect forever (until the coupon budget
  // trips). One submission per coupon code is enough.
  const previewedForRef = useRef("");
  const submitPreview = (coupon: string) => {
    const key = `${event?.id ?? eventId}:${coupon}`;
    if (previewedForRef.current === key) return;
    previewedForRef.current = key;
    const body = new FormData();
    body.set("intent", "pricing-preview");
    body.set("eventId", event?.id ?? eventId);
    body.set("couponCode", coupon);
    previewFetcher.submit(body, { method: "post" });
  };

  useEffect(() => {
    if (festival || !event || !user?.id || !event.isPaid) return;
    const hasMemberPricing = event.ieeeMemberDiscountPercent > 0;
    if (!hasMemberPricing && !appliedCouponCode) {
      setPricingPreview(null);
      return;
    }
    const timer = window.setTimeout(() => submitPreview(appliedCouponCode), 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- previewFetcher identity changes every render
  }, [appliedCouponCode, event, user?.id]);

  useEffect(() => {
    const data = previewFetcher.data;
    if (!data) return;
    if (data.ok && data.preview) {
      setPricingPreview(data.preview);
      if (appliedCouponCode) setCouponError(null);
    } else if (!data.ok) {
      setPricingPreview(null);
      if (appliedCouponCode) setCouponError(data.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to each preview answer once
  }, [previewFetcher.data]);

  const handleApplyCoupon = async () => {
    if (!event || !couponCode.trim()) {
      setAppliedCouponCode("");
      setCouponError(couponCode.trim() ? null : "Enter a coupon code");
      return;
    }
    setCouponApplying(true);
    setCouponError(null);
    submitPreview(couponCode.trim().toUpperCase());
  };

  // The coupon answer lands in the preview effect above; applying only records
  // which code the attendee chose, and the preview error clears it again.
  useEffect(() => {
    if (couponApplying && previewFetcher.state === "idle" && previewFetcher.data) {
      setCouponApplying(false);
      const data = previewFetcher.data;
      if (data.ok && data.preview) {
        setCouponCode(data.preview.requestedCouponCode);
        setAppliedCouponCode(data.preview.requestedCouponCode);
        setPricingPreview(data.preview);
      } else if (!data.ok) {
        setAppliedCouponCode("");
        setPricingPreview(null);
        setCouponError(data.error);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per preview answer
  }, [previewFetcher.data, previewFetcher.state]);

  const waitlistFetcher = useFetcher<RegisterActionData>();
  useEffect(() => {
    const data = waitlistFetcher.data;
    if (!data || waitlistFetcher.state !== "idle") return;
    setWaitlistBusy(false);
    if (data.ok) {
      toast.success(data.state ? "You joined the waitlist" : "You left the waitlist");
      void revalidator.revalidate();
    } else {
      toast.error(data.error);
      void revalidator.revalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [waitlistFetcher.data, waitlistFetcher.state]);

  const handleJoinWaitlist = async () => {
    if (!event || !user?.id) return;
    const eligibility = evaluateAudienceEligibility(event, { programmeCode, branch, semester });
    if (!eligibility.eligible) {
      toast.error(eligibility.message);
      return;
    }
    setWaitlistBusy(true);
    const body = new FormData();
    body.set("intent", "waitlist-join");
    body.set("eventId", event.id);
    body.set("programmeCode", programmeCode);
    body.set("branch", branch.trim());
    body.set("semester", semester);
    waitlistFetcher.submit(body, { method: "post" });
  };

  const handleLeaveWaitlist = async () => {
    if (!event || !user?.id) return;
    setWaitlistBusy(true);
    const body = new FormData();
    body.set("intent", "waitlist-leave");
    body.set("eventId", event.id);
    waitlistFetcher.submit(body, { method: "post" });
  };

  const validate = (chapter?:number): boolean => {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Full name is required";
    if (!email.trim()) next.email = "Your signed-in account needs an email address";
    const phoneDigits = phone.replace(/\D/g, "");
    if (!phone.trim()) next.phone = "Phone number is required";
    else if (festival && !festivalPhone(phone)) next.phone = "Enter a phone number with 10–15 digits.";
    else if (phoneDigits.length < 10) next.phone = "Enter a valid phone number with at least 10 digits";
    if (!college.trim()) next.college = "College or institution is required";
    const eligibility = event ? evaluateAudienceEligibility(event, { programmeCode, branch, semester }) : null;
    if (eligibility && !eligibility.eligible) {
      if (eligibility.code.startsWith("PROGRAMME") || eligibility.code === "OTHER_PROGRAMME_REQUIRED") next.branch = eligibility.message;
      if (eligibility.code.startsWith("SEMESTER")) next.semester = eligibility.message;
    }
    for (const field of event?.formFields || []) {
      if (!field.required) continue;
      const value = customFields[field.id];
      if (!value || (field.type === "checkbox" && value !== "true")) next[field.id] = `${field.label} is required`;
    }
    if (event?.isPaid && couponCode.trim() && appliedCouponCode !== couponCode.trim().toUpperCase()) next.coupon = "Apply or clear the coupon code before continuing";
    if(festival&&!festival.deferred&&!festival.choices.some(t=>t.session_id===workshop&&t.availability!=="Full"))next.workshop='Choose an available workshop';
    if(festival&&claimError(ieeeMembershipId,referral))next.claim=claimError(ieeeMembershipId,referral);
    if (!acceptedTerms) next.terms = "Please confirm the information before continuing";
    // Validate just the visible chapter on Next. Always recheck everything on submission.
    if (chapter !== undefined) {
      for (const key in next) if (flightStep(key) !== chapter) delete next[key];
    }
    setErrors(next);
    if (Object.keys(next).length) window.requestAnimationFrame(() => document.getElementById('registration-errors')?.focus());
    return Object.keys(next).length === 0;
  };

  const registerFetcher = useFetcher<RegisterActionData>();

  // A successful registration is answered with the identifiers, not a redirect,
  // so the local profile memory can be written before leaving the page.
  useEffect(() => {
    const data = registerFetcher.data;
    if (!data || registerFetcher.state !== "idle") return;
    if (!data.ok) {
      setSubmitting(false);
      if (festival && data.code === "CHECK_BOOKING") setCheckBooking(true);
      const lostSeat = festival && data.code === "FESTIVAL_UNAVAILABLE" && !festival.deferred &&
        !festival.choices.some(t => t.session_id === workshop && t.availability !== "Full");
      if (lostSeat) {
        choose("");
        setAcceptedTerms(false);
        setFlightStepIndex(2);
      } else if (festival && ["MEMBER_CLAIM_CONFLICT", "INVALID_CLAIM"].includes(data.code ?? "")) {
        setAcceptedTerms(false);
        setFlightStepIndex(3);
      }
      setSubmitError(lostSeat ? "That workshop just filled up. Pick another — your details are still here." : data.error);
      if (!festival) toast.error(data.error);
      window.requestAnimationFrame(() => document.getElementById("registration-submit-error")?.focus());
      return;
    }
    if (festival && user?.id && event) clearFlightProgress(user.id, event.id);
    if (!festival && user?.id && event) {
      saveRegistrationProfile(user.id, { name: name.trim(), phone: phone.trim(), college: college.trim(), branch: programmeCode && programmeCode !== "OTHER" ? programmeLabel(programmeCode) : branch.trim(), semester: normalizeSemester(semester) || semester.trim(), isIeeeMember, ieeeMembershipId: ieeeMembershipId.trim() });
      clearRegistrationDraft(user.id, event.id);
    }
    if (data.paymentRequired && data.registrationId) {
      navigate(`/payment/${data.registrationId}`, { replace: true });
    } else if (data.ticketId) {
      toast.success("Registration confirmed");
      navigate(`/ticket/${data.ticketId}`, { replace: true });
    } else {
      setSubmitting(false);
      setSubmitError("No ticket was returned. Check your registration before retrying.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per registration answer
  }, [registerFetcher.data, registerFetcher.state]);

  const handleSubmit = (submitEvent: React.FormEvent) => {
    submitEvent.preventDefault();
    setSubmitError(null);
    if (checkBooking) { window.location.reload(); return; }
    if (!event || !user?.id || !validate()) return;
    setSubmitting(true);
    const body = new FormData();
    body.set("intent", "register");
    body.set("eventId", event.id);
    body.set("couponCode", appliedCouponCode || "");
    body.set("formResponses", JSON.stringify({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      college: college.trim(),
      programmeCode,
      branch: branch.trim(),
      semester: normalizeSemester(semester) || semester.trim(),
      isIeeeMember,
      ieeeMembershipId: ieeeMembershipId.trim() || undefined,
      ...customFields,
      ...(festival?{workshop:festival.deferred?'':workshop,termsRevision:acceptedTerms?festival.revision:'',quotePaise:Math.round(rate*100),isIeeeMember:!!ieeeMembershipId,ieeeMembershipId,referralCode:referral}:{}),
    }));
    registerFetcher.submit(body, { method: "post" });
  };

  if(festival&&authStatus!=='loading'&&owner!==user?.id)return <main className="p-20"><a href={`/register/${eventId}`}>Your session changed. Reload registration.</a></main>;
  if (loading) {
    return <div className="grid min-h-dvh place-items-center bg-[#f4f2ed]"><Loader2 className="h-8 w-8 animate-spin text-[#00629B]" /></div>;
  }
  if (error || !event) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#f4f2ed] px-5 text-[#111315]">
        <div className="w-full max-w-lg border-y border-black/15 py-10 text-center">
          <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-rose-700">Registration unavailable</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-0.055em]">{error || "Event not found"}</h1>
          <p className="mt-3 text-sm text-black/58">This event is unavailable or has been removed.</p>
          <Link viewTransition to="/events" className="mt-7 inline-flex items-center gap-2 font-bold text-[#00629B]">Browse events <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    );
  }

  const eventHref = festival ? "/infinia" : event.slug ? `/events/${event.slug}` : "/events";
  const seatsLeft = festival
    ? null
    : event.maxCapacity && event.maxCapacity > 0 ? Math.max(0, event.maxCapacity - occupiedSeats) : null;
  const effectiveAmount = pricingPreview?.amount ?? event.price;
  const effectivePaid = effectiveAmount > 0;

  const ProfileInput=festival?Input:"input";
  const academicFields=<>
<label className="sm:col-span-2"><FieldLabel label="College or institution *" complete={college.trim().length >= 2 && !errors.college} /><ProfileInput id="registration-college" aria-invalid={Boolean(errors.college)} aria-describedby={errors.college ? "registration-college-error" : undefined} value={college} onChange={(e) => setCollege(e.target.value)} autoComplete={festival ? "off" : "organization"} className={`${fieldClass} ${errors.college ? "border-rose-500" : ""}`} placeholder="Your college or institution" />{errors.college && <span id="registration-college-error" className="mt-1.5 block text-xs text-rose-600">{errors.college}</span>}</label>
<AcademicSelectors event={event} programmeCode={programmeCode} branch={branch} semester={semester} onProgrammeCode={setProgrammeCode} onBranch={setBranch} onSemester={setSemester} errors={errors} /></>;
  const identityFields=<>
                      <label className="sm:col-span-2"><FieldLabel label="Full name *" complete={name.trim().length >= 2 && !errors.name} /><ProfileInput id="registration-name" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "registration-name-error" : undefined} value={name} onChange={(e) => setName(e.target.value)} autoComplete={festival ? "off" : "name"} className={`${fieldClass} ${errors.name ? "border-rose-500" : ""}`} placeholder="Your full name" />{errors.name && <span id="registration-name-error" className="mt-1.5 block text-xs text-rose-600">{errors.name}</span>}</label>
                      <label htmlFor="registration-email"><FieldLabel label="Email" complete={Boolean(email)} /><ProfileInput id="registration-email" value={email} readOnly autoComplete="email" className={fieldClass} /><span className="mt-1 block text-[10px] text-black/58">From your signed-in account</span></label>
                      <label><FieldLabel label="Phone *" complete={(festival ? festivalPhone(phone) : phone.replace(/\D/g, "").length >= 10) && !errors.phone} /><ProfileInput id="registration-phone" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "registration-phone-error" : undefined} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete={festival ? "off" : "tel"} className={`${fieldClass} ${errors.phone ? "border-rose-500" : ""}`} placeholder="+91 98765 43210" />{errors.phone && <span id="registration-phone-error" className="mt-1.5 block text-xs text-rose-600">{errors.phone}</span>}</label>
                      {!festival&&academicFields}</>;
  const additionalFields=<>                        {event.formFields.map((field) => (
                          <div key={field.id}>
                            {field.type !== "checkbox" && <label htmlFor={field.id}><FieldLabel label={`${field.label}${field.required ? " *" : ""}`} complete={Boolean(customFields[field.id]) && !errors[field.id]} /></label>}
                            <DynamicField field={field} value={customFields[field.id] || ""} onChange={(value) => setCustomFields((current) => ({ ...current, [field.id]: value }))} error={errors[field.id]} />
                            {errors[field.id] && <p className="mt-1.5 text-xs text-rose-600">{errors[field.id]}</p>}
                          </div>
                        ))}</>;
  const rate=festival?.memberPrice&&memberPattern.test(ieeeMembershipId)?festival.memberPrice:event.price;
  if(festival){
    if(!user)return <FlightShell><section><h1>Register for INFINIA</h1><a className="depart" href={`/auth/google?next=${encodeURIComponent(registrationLink(`/register/${eventId}`, search, new URLSearchParams(search).get("workshop")?.slice(0,128)))}`}>Sign in with Google</a></section></FlightShell>;
    if(registrationState?.found && !submitting)return <FlightShell><div className="returning"><StatusCard event={event} state={registrationState}/><a href="/my-infinia">My INFINIA</a></div></FlightShell>;
    if(action==="closed")return <FlightShell><section><h1>{waitlistState?.state?.status==='waiting'?"You’re in line.":capacityFull?"All seats taken.":"Registration closed."}</h1>{capacityFull&&event.waitlistEnabled&&(waitlistState?.state?.status==='waiting'?<button className="depart" disabled={waitlistBusy} onClick={handleLeaveWaitlist}>Leave waitlist</button>:<><div className="flightFields"><AcademicSelectors event={event} programmeCode={programmeCode} branch={branch} semester={semester} onProgrammeCode={setProgrammeCode} onBranch={setBranch} onSemester={setSemester}/></div><button className="depart" disabled={waitlistBusy} onClick={handleJoinWaitlist}>Join waitlist</button></>)}</section></FlightShell>;
    return <Flight key={festival.revision} booking={festival} checkBooking={checkBooking} phone={phone} college={college} details={<>{hasWaitlistOffer&&<p>Reserved until {istInput(waitlistState?.state?.offerExpiresAt||'')} IST</p>}<div className="flightFields">{identityFields}</div></>} validate={validate} academic={<div className="flightFields">{academicFields}{additionalFields}</div>} step={flightStepIndex} setStep={setFlightStepIndex} workshop={workshop} choose={choose} identity={name.trim()} rate={rate} member={ieeeMembershipId} onID={setIeeeMembershipId} referral={referral} onReferral={setReferral} accepted={acceptedTerms} onAccept={setAcceptedTerms} resetErrors={()=>{setErrors({});setSubmitError(null)}} busy={submitting} errors={errors} failure={submitError} submit={handleSubmit}/>;
  }
  return (
    <div className="min-h-dvh journey-paper selection:bg-[#00629B] selection:text-white">
      <header className="border-b border-black/12">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-5 px-5 py-5 sm:px-8 lg:px-12">
          <Link viewTransition to="/" className="text-[10px] font-black uppercase tracking-[0.22em]">IEEE Sahrdaya</Link>
          <BookingProgress paid={effectivePaid} />
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-5 pb-28 pt-8 sm:px-8 lg:px-12 lg:pb-20 lg:pt-12">
        <Link viewTransition to={eventHref} className="group inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.17em] text-black/58 transition hover:text-[#00629B]">
          <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" /> Back to event
        </Link>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(280px,0.72fr)_minmax(0,1.55fr)] lg:gap-9">
          <aside className="journey-sheet h-fit p-6 lg:sticky lg:top-8">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#00629B]">Registration</p>
            <h1 className="mt-4 max-w-lg text-3xl font-semibold leading-[1.02] tracking-[-0.06em] sm:text-4xl lg:text-[2.75rem]">{event.title}</h1>

            <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-dashed border-black/20 py-5">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">When</p>
                <p className="mt-2 text-sm font-semibold">{`${formatDate(event.date)}${event.timeTbc ? "" : ` · ${formatEventTime(event.date)} IST`}`}</p>{event.timeTbc && <p className="mt-1 text-xs font-medium text-[#00629B]">Time to be confirmed</p>}
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">Where</p>
                <p className="mt-2 text-sm font-semibold leading-snug">{event.attendanceMode === "online" ? "Online" : event.venue || event.locationAddress || "Venue to be confirmed"}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">Registration fee (INR)</p>
                <div className="mt-2 flex items-baseline gap-2">
                  <p className="text-3xl font-semibold tracking-[-0.05em]">{effectivePaid ? `₹${effectiveAmount}` : "Free"}</p>
                  {pricingPreview && pricingPreview.discountAmount > 0 && <span className="text-xs text-black/58 line-through">₹{event.price}</span>}
                </div>
              </div>
              {seatsLeft !== null && (
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-black/58">Availability</p>
                  <p className="mt-2 text-sm font-semibold">{seatsLeft} seats left</p>
                </div>
              )}
            </div>

            {memoryReady && user && action === "register" && (
              <p className="mt-5 text-xs leading-5 text-black/58">Your reusable attendee details are remembered after you register. A draft does not reserve a seat.</p>
            )}
          </aside>

          <section className="journey-sheet min-w-0 p-5 sm:p-8">
            {authStatus === "loading" || registrationStateLoading || (Boolean(user) && capacityFull && event.waitlistEnabled && waitlistLoading) ? (
              <div className="border-y border-black/12 py-12">
                <div className="flex items-center gap-3 text-sm text-black/70"><Loader2 aria-hidden="true" className="h-7 w-7 animate-spin text-[#00629B]" />Checking your registration…</div>
                <noscript>Enable JavaScript to sign in and complete registration.</noscript>
                <RegistrationPolicies refundPolicy={event.refundPolicy} />
              </div>
            ) : !user ? (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="border-y border-black/12 py-10">
                <ShieldCheck className="h-8 w-8 text-[#00629B]" />
                <p className="mt-7 text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Before we continue</p>
                <h2 className="mt-3 text-4xl font-semibold tracking-[-0.055em]">Sign in once.</h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-black/58">Your account keeps the registration, payment and ticket tied to you and prevents duplicate registrations.</p>
                <RegistrationPolicies refundPolicy={event.refundPolicy} />
                <button type="button" onClick={()=>{void signIn();}} className="group mt-7 inline-flex items-center gap-3 border-y border-[#00629B] py-4 text-lg font-bold text-[#00629B]">Sign in with Google <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" /></button>
              </motion.div>
            ) : registrationState?.found ? (
              <StatusCard event={event} state={registrationState} />
            ) : action === "closed" ? (
              capacityFull && event.waitlistEnabled ? (
                <div className="border-y border-black/12 py-10">
                  <Clock3 className={`h-8 w-8 ${waitlistState?.state?.status === "waiting" ? "text-[#00629B]" : "text-black/58"}`} />
                  <p className="mt-7 text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Waitlist</p>
                  <h2 className="mt-3 text-4xl font-semibold tracking-[-0.055em]">{waitlistState?.state?.status === "waiting" ? "You’re in line." : "Event full."}</h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-black/58">
                    {waitlistState?.state?.status === "waiting"
                      ? `Your current position is ${waitlistState.state.position || "being calculated"}. When a place opens, it is reserved for you for a limited time.`
                      : "All available seats are reserved. Join the waitlist and the system will hold a released place for you before offering it to anyone else."}
                  </p>
                  {waitlistState?.state?.status !== "waiting" && (event.eligibleProgrammes.length > 0 || event.eligibleSemesters.length > 0) && <div className="mt-6 grid max-w-xl gap-5 sm:grid-cols-2"><AcademicSelectors event={event} programmeCode={programmeCode} branch={branch} semester={semester} onProgrammeCode={setProgrammeCode} onBranch={setBranch} onSemester={setSemester} /></div>}
                  {waitlistState?.state?.status === "waiting" ? (
                    <button type="button" disabled={waitlistBusy} onClick={() => void handleLeaveWaitlist()} className="mt-7 min-h-11 border-y border-black/20 py-3 text-sm font-bold text-black/58 transition hover:text-rose-700 disabled:opacity-40">{waitlistBusy ? "Updating…" : "Leave waitlist"}</button>
                  ) : (
                    <button type="button" disabled={waitlistBusy} onClick={() => void handleJoinWaitlist()} className="group mt-7 inline-flex min-h-11 items-center gap-3 border-y border-[#00629B] py-4 text-lg font-bold text-[#00629B] disabled:opacity-40">
                      {waitlistBusy ? "Joining…" : "Join waitlist"} {!waitlistBusy && <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />}
                    </button>
                  )}
                </div>
              ) : (
                <div className="border-y border-black/12 py-10">
                  <Clock3 className="h-8 w-8 text-black/58" />
                  <h2 className="mt-5 text-4xl font-semibold tracking-[-0.055em]">{capacityFull ? "Event full." : "Registration closed."}</h2>
                  <p className="mt-3 text-sm leading-6 text-black/58">{capacityFull ? "All available seats are currently reserved." : "This event is no longer accepting new registrations."}</p>
                </div>
              )
            ) : (
              <form onSubmit={handleSubmit}>
                {hasWaitlistOffer && waitlistState?.state && (
                  <div className="mb-8 border-y border-emerald-600/30 bg-emerald-50/60 py-5 text-emerald-900">
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em]">Reserved waitlist place</p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">A seat is held for you.</h2>
                    <p className="mt-2 max-w-xl text-sm leading-6">Complete this registration before {waitlistState.state.offerExpiresAt ? `${istInput(waitlistState.state.offerExpiresAt).replace("T"," ")} IST` : "the offer expires"}. Other registrations cannot take this reserved place.</p>
                  </div>
                )}
                {Object.keys(errors).length > 0 && <div id="registration-errors" tabIndex={-1} role="alert" className="my-6 border-l-2 border-rose-600 bg-rose-50 p-5 text-sm text-rose-800"><h2 className="font-semibold">Please check your registration details</h2><ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(errors).map(([key, message]) => <li key={key}>{message}</li>)}</ul></div>}
                <section className="border-t border-black/12 py-8 sm:py-10">
                  <div className="grid gap-6 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-10">
                    <div>
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Attendee</p>
                      <h2 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">Your details</h2>
                    </div>
                    <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
                      {identityFields}
                    </div>
                  </div>

                  {event.collectIeeeMember && (
                    <div className="mt-8 grid gap-6 border-t border-black/10 pt-7 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-10">
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">IEEE membership</p>
                      <div>
                        <label className="flex cursor-pointer items-center gap-3"><input type="checkbox" checked={isIeeeMember} onChange={(e) => { setIsIeeeMember(e.target.checked); setErrors((current) => { const next = { ...current }; delete next.ieeeMembershipId; return next; }); }} className="h-4 w-4 accent-[#00629B]" /><span className="text-sm font-semibold">I am an IEEE member</span></label>
                        <AnimatePresence initial={false}>{isIeeeMember && <motion.label initial={reduceMotion ? false : { opacity: 0, height: 0 }} animate={reduceMotion ? undefined : { opacity: 1, height: "auto" }} exit={reduceMotion ? undefined : { opacity: 0, height: 0 }} transition={reduceMotion ? { duration: 0 } : undefined} className="mt-5 block overflow-hidden"><span className="block text-xs font-bold">IEEE Membership ID</span><input id="registration-ieeeMembershipId" aria-invalid={Boolean(errors.ieeeMembershipId)} aria-describedby={errors.ieeeMembershipId ? "registration-ieeeMembershipId-error" : undefined} value={ieeeMembershipId} onChange={(e) => { setIeeeMembershipId(e.target.value); setErrors((current) => { const next = { ...current }; delete next.ieeeMembershipId; return next; }); }} className={`${fieldClass} ${errors.ieeeMembershipId ? "border-rose-500" : ""}`} placeholder="Membership ID" />{errors.ieeeMembershipId && <span id="registration-ieeeMembershipId-error" className="mt-1.5 block text-xs text-rose-600">{errors.ieeeMembershipId}</span>}{event.ieeeMemberDiscountPercent > 0 && <span className="mt-2 block text-xs text-black/58">The {event.ieeeMemberDiscountPercent}% discount applies to accounts with current membership verification. Contact the organizers if you need your membership verified.</span>}{pricingPreview?.discountSource === "ieee_member" && <span className="mt-2 block text-xs font-semibold text-emerald-700">{pricingPreview.label} · ₹{pricingPreview.amount}</span>}</motion.label>}</AnimatePresence>
                      </div>
                    </div>
                  )}
                </section>

                {event.formFields.length > 0 && (
                  <section className="border-t border-black/12 py-8 sm:py-10">
                    <div className="grid gap-6 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-10">
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Event</p>
                        <h2 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">Event questions</h2>
                      </div>
                      <div className="space-y-7">
                        {additionalFields}
                      </div>
                    </div>
                  </section>
                )}

                <section className="border-y border-black/12 py-8 sm:py-10">
                  <div className="grid gap-7 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-10">
                    <div>
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#00629B]">Confirm</p>
                      <h2 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">Review & continue</h2>
                    </div>
                    <div>
                      {event.isPaid && (
                        <div className="mb-7 border-y border-black/12 py-5">
                          <div className="flex items-start gap-3">
                            <BadgePercent className="mt-0.5 h-5 w-5 text-[#00629B]" />
                            <div>
                              <p className="text-sm font-bold">Have a coupon?</p>
                              <p className="mt-1 text-xs leading-5 text-black/58">Apply it to review your discounted fee. Checkout shows the exact total.</p>
                            </div>
                          </div>
                          <div className="mt-4 flex max-w-lg gap-3">
                            <label htmlFor="registration-coupon-code" className="sr-only">Coupon code</label>
                            <input
                              id="registration-coupon-code"
                              value={couponCode}
                              onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setAppliedCouponCode(""); setPricingPreview(null); setCouponError(null); setErrors((current) => { const next = { ...current }; delete next.coupon; return next; }); }}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleApplyCoupon(); } }}
                              autoComplete="off"
                              spellCheck={false}
                              placeholder="COUPON CODE"
                              className={`${fieldClass} min-w-0 flex-1 font-mono uppercase`}
                            />
                            <button
                              type="button"
                              onClick={() => void handleApplyCoupon()}
                              disabled={couponApplying || !couponCode.trim()}
                              className="min-h-11 shrink-0 border-b border-[#00629B] px-4 text-xs font-bold uppercase tracking-[0.12em] text-[#00629B] disabled:border-black/15 disabled:text-black/40"
                            >
                              {couponApplying ? "Checking…" : "Apply"}
                            </button>
                          </div>
                          {(couponError || errors.coupon) && <p className="mt-2 text-xs font-medium text-rose-600">{couponError || errors.coupon}</p>}
                          {pricingPreview && appliedCouponCode && (
                            <div className="mt-4 flex max-w-lg items-center justify-between gap-4 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                              <span><strong>{appliedCouponCode}</strong> · {pricingPreview.discountSource === "coupon" ? `${pricingPreview.couponDiscountPercent}% off` : pricingPreview.label}</span>
                              <span className="shrink-0 font-bold">₹{pricingPreview.amount}</span>
                            </div>
                          )}
                        </div>
                      )}
                      <div className="mb-5 rounded-2xl bg-[#eff7fc] p-5 text-sm text-slate-800">
                        <p className="font-mono text-xs font-bold uppercase tracking-wider text-ieee-blue">Review your booking</p>
                        <p className="mt-3 text-lg font-semibold leading-tight">{event.title}</p>
                        <p className="mt-2">{name.trim() || "Enter your name above"}</p>
                        <div className="mt-4 flex justify-between gap-2 border-t border-dashed border-sky-900/25 pt-3 font-bold" aria-live="polite"><span>Registration fee</span><span>{effectivePaid ? `₹${effectiveAmount}` : "Free"}</span></div>
                        {effectivePaid && <p className="mt-2 text-xs leading-5">Your exact UPI total, including gateway fees (inclusive of GST), appears at checkout. Don’t send money yet.</p>}
                      </div>
                      <RegistrationPolicies refundPolicy={event.refundPolicy} />
                      <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-1 h-4 w-4 accent-[#00629B]" /><span className="text-sm leading-6 text-black/70">I confirm that the information above is accurate and agree to the event terms.</span></label>
                      {errors.terms && <p className="mt-2 text-xs text-rose-600">{errors.terms}</p>}
                      {submitError && (
                        <div
                          id="registration-submit-error"
                          tabIndex={-1}
                          role="alert"
                          className="mt-5 max-w-lg border-l-2 border-rose-600 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                        >
                          {submitError}
                        </div>
                      )}

                      <motion.button
                        type="submit"
                        disabled={submitting}
                        whileHover={submitting ? undefined : { x: 2 }}
                        whileTap={submitting ? undefined : { scale: 0.99 }}
                        transition={{ duration: MOTION_DURATION.micro, ease: MOTION_EASE }}
                        className="group relative mt-7 flex w-full items-center justify-between overflow-hidden rounded-xl bg-[#00629B] px-5 py-4 text-left text-base font-bold text-white transition disabled:opacity-60 sm:max-w-lg"
                      >
                        <span>{submitting ? "Reserving your seat…" : effectivePaid ? `Continue to payment · ₹${effectiveAmount}` : "Confirm free registration"}</span>
                        {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : effectivePaid ? <CreditCard className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" /> : <Ticket className="h-5 w-5 transition-transform group-hover:translate-x-1" />}
                        {submitting && (
                          <motion.span
                            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[#00629B]"
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 1.2, ease: MOTION_EASE }}
                          />
                        )}
                      </motion.button>
                      <p className="mt-4 max-w-lg text-xs leading-5 text-black/58">{effectivePaid ? "Your ticket is issued only after payment is captured. Coupons are revalidated when you continue." : "Your ticket is created immediately after confirmation."}</p>
                    </div>
                  </div>
                </section>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
