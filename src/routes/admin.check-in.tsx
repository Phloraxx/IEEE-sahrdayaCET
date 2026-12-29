import { Roster } from "@/features/admin/roster";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { attendanceDesk } from "@/server/attendance/desk";
import { Link, useLoaderData, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  CameraOff,
  ImagePlus,
  QrCode,
  CheckCircle2,
  CircleAlert,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanLine,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { checkInWorkspaceTicket } from "@/lib/data/workspace.client";
import {
  attendanceRequestError,
  correctSessionAttendance,
  getAttendanceContext,
  getAttendanceSessionState,
  recordSessionAttendance,
  type AttendanceContextEvent,
  type AttendanceRecentRow,
} from "@/lib/data/attendance.client";
import { formatDateTime } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";

interface BarcodeValue {
  rawValue: string;
}
interface Detector {
  detect(source: HTMLVideoElement): Promise<BarcodeValue[]>;
}
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

declare global {
  interface Window {
    BarcodeDetector?: DetectorConstructor;
  }
}

type FeedbackKind =
  | "review"
  | "success"
  | "duplicate"
  | "wrong"
  | "invalid"
  | "offline"
  | "unknown"
  | "error";
interface ScanFeedback {
  verifyFor?: string;
  kind: FeedbackKind;
  decision?: "Recorded" | "Retry confirmed" | "Correction saved";
  title: string;
  message: string;
  /** What the operator should do next — admission is never implied without a success result. */
  recovery?: string;
  ticketId?: string;
  userName?: string;
  occurredAt?: string;
}
interface CorrectionState {
  row: AttendanceRecentRow;
  action: "manual_add" | "manual_remove";
}

function ticketIdFromScan(value: string): string {
  const raw = value.trim();
  if (/^TKT-[A-Z0-9_-]{6,100}$/i.test(raw)) return raw;
  try {
    const url = new URL(raw);
    const match = url.pathname.match(/^\/ticket\/([^/]+)$/i);
    return match?.[1] ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

function getDeviceId(): string {
  if (typeof window === "undefined") return "";
  const key = "ieee-attendance-device-id";
  try {
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const value =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(key, value);
    return value;
  } catch {
    return "web-session";
  }
}

function idempotencyKey(deviceId: string, sessionId: string): string {
  const nonce =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${deviceId}:${sessionId}:${nonce}`.slice(0, 180);
}

function operatorFeedback(kind: FeedbackKind) {
  if (typeof window === "undefined") return;
  try {
    if (navigator.vibrate) navigator.vibrate(kind === "success" ? 70 : [60, 45, 60]);
  } catch {
    /* optional hardware feedback */
  }
  try {
    if (typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = kind === "success" ? 880 : kind === "duplicate" ? 520 : 240;
    gain.gain.value = 0.035;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.09);
    oscillator.addEventListener(
      "ended",
      () => {
        void context.close();
      },
      { once: true },
    );
  } catch {
    /* audio feedback is best-effort */
  }
}

function defaultEvent(events: AttendanceContextEvent[], now: number): AttendanceContextEvent | undefined {
  const enabledPublished = events.filter((event) => event.status === "published" && event.checkInEnabled);
  if (enabledPublished.length) {
    return enabledPublished.slice().sort((a, b) => {
      const aTime = Date.parse(a.date || "");
      const bTime = Date.parse(b.date || "");
      return (
        Math.abs((Number.isFinite(aTime) ? aTime : now) - now) -
        Math.abs((Number.isFinite(bTime) ? bTime : now) - now)
      );
    })[0];
  }
  return events[0];
}

/**
 * Map the attendance islands' actual response codes to distinct operator
 * outcomes (audited in attendance/service.ts + workspace/service.ts):
 * ALREADY_PRESENT/ALREADY_CHECKED_IN, WRONG_EVENT/WRONG_SESSION,
 * REGISTRATION_NOT_FOUND + NOT_CONFIRMED + CHECKIN_* (invalid/not admitted),
 * transport failures (no code) are unknown — never admission, never queued.
 */
function feedbackFromError(error: unknown): ScanFeedback {
  const parsed = attendanceRequestError(error);
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      kind: "offline",
      title: "Offline — not admitted yet",
      message: "Nothing was sent and nothing is queued on this device.",
      recovery: "Reconnect, then scan the same ticket again. Admission is only confirmed when a success result shows.",
    };
  }
  if (parsed.code === "ALREADY_PRESENT" || parsed.code === "ALREADY_CHECKED_IN") {
    return {
      kind: "duplicate",
      title: "Already recorded",
      message: parsed.message,
      recovery: "This person is already in. Do not record them again — direct them in and move to the next ticket.",
    };
  }
  if (parsed.code === "WRONG_WORKSHOP" || parsed.code === "WRONG_EVENT" || parsed.code === "WRONG_SESSION") {
    return {
      kind: "wrong",
      title: "Wrong event or session",
      message: parsed.message,
      recovery: "Not admitted here. Send the attendee to the correct event/session desk — do not override from this screen.",
    };
  }
  if (
    parsed.code === "REGISTRATION_NOT_FOUND" ||
    parsed.code === "TICKET_REQUIRED" ||
    parsed.code === "NOT_CONFIRMED" ||
    parsed.code === "CHECKIN_NOT_ACTIVE" ||
    parsed.code === "CHECKIN_DISABLED" ||
    parsed.code === "SESSION_CHECKIN_DISABLED" ||
    parsed.code === "ATTENDANCE_DISABLED"
  ) {
    return {
      kind: "invalid",
      title: "Not admitted",
      message: parsed.message,
      recovery:
        "Check the ticket code and that the registration is confirmed. If it still looks wrong, ask the event lead — do not wave the attendee through and do not queue the scan.",
    };
  }
  if (!parsed.code) {
    return {
      kind: "unknown",
      title: "Outcome unknown",
      message: parsed.message || "The request did not complete.",
      recovery:
        "The scan may not have reached the server. Check the present count / recent scans before scanning again — do not assume admission. Nothing is queued offline.",
    };
  }
  return {
    kind: "error",
    title: "Check-in failed",
    message: parsed.message,
    recovery: "Not admitted on this attempt. Check attendance before retrying. No offline queue.",
  };
}

function cameraErrorMessage(error: unknown): string {
  const name = error && typeof error === "object" ? String((error as { name?: unknown }).name ?? "") : "";
  if (name === "NotAllowedError")
    return "Camera permission denied. Allow camera access for this site in your browser settings, or use manual ticket entry — nothing was scanned.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No usable camera was found. Use manual ticket entry below.";
  if (name === "NotReadableError")
    return "The camera is busy or unavailable (another app may be using it). Close it and retry, or use manual ticket entry.";
  return error instanceof Error && error.message ? error.message : "Camera permission was denied or unavailable.";
}

async function qrReader(): Promise<Detector> {
  if (window.BarcodeDetector) {
    try {
      return new window.BarcodeDetector({ formats: ["qr_code"] });
    } catch {
      /* QR support varies by device. */
    }
  }
  const { default: decode } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Use ticket entry. Video decoding is unavailable.");
  return {
    async detect(video) {
      if (!video.videoWidth) return [];
      canvas.width = Math.min(video.videoWidth, 800);
      canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = decode(frame.data, frame.width, frame.height);
      return qr ? [{ rawValue: qr.data }] : [];
    },
  };
}
import { requireWorkspace } from "@/server/admin/guard";
export async function loader({ request }: { request: Request }) {
  const { actor } = await requireWorkspace(request, "checkin.manage");
  return { desk: await attendanceDesk(actor), now: Date.now(), canCorrect: actor.role === "admin" };
}
export default function AdminCheckIn() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [ticketId, setTicketId] = useState("");
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [reading, setReading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [correction, setCorrection] = useState<CorrectionState | null>(null);
  const [correctionNote, setCorrectionNote] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const ticketInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const lastScanRef = useRef<{ ticketId: string; at: number }>({
    ticketId: "",
    at: 0,
  });

  const { desk, now, canCorrect } = useLoaderData<typeof loader>();
  const generation = useRef(0);
  const context = useQuery({
    initialData: desk,
    staleTime: 10000,
    gcTime: 0,
    queryKey: ["attendance-context"],
    queryFn: getAttendanceContext,
    refetchInterval: 15_000,
  });
  const events = useMemo(
    () => context.data?.events ?? [],
    [context.data?.events],
  );
  const requestedEventId = searchParams.get("event") || "";
  const requestedSessionId = searchParams.get("session") || "";
  const selectedEvent = useMemo(
    () =>
      requestedEventId ? events.find((event) => event.id === requestedEventId) : defaultEvent(events, now),
    [events, requestedEventId, now],
  );
  const selectedSession = useMemo(() => {
    if (!selectedEvent || selectedEvent.mode !== "sessions") return undefined;
    if (requestedSessionId) return selectedEvent.sessions.find((session) => session.id === requestedSessionId);
    return (
      selectedEvent.sessions.find(
        (session) => session.attendanceEnabled && session.checkInEnabled,
      ) ??
      selectedEvent.sessions[0]
    );
  }, [requestedSessionId, selectedEvent]);

  useEffect(() => {
    if (!selectedEvent || (requestedSessionId && !selectedSession)) return;
    const eventId = selectedEvent.id;
    const sessionId =
      selectedEvent.mode === "sessions" ? selectedSession?.id || "" : "";
    if (eventId === requestedEventId && sessionId === requestedSessionId)
      return;
    const next = new URLSearchParams(searchParams);
    next.set("event", eventId);
    if (sessionId) next.set("session", sessionId);
    else next.delete("session");
    setSearchParams(next, { replace: true });
  }, [
    requestedEventId,
    requestedSessionId,
    searchParams,
    selectedEvent,
    selectedSession,
    setSearchParams,
  ]);

  const sessionState = useQuery({
    queryKey: ["attendance-session-state", selectedSession?.id],
    gcTime: 0,
    queryFn: () => getAttendanceSessionState(selectedSession!.id),
    enabled: Boolean(selectedSession?.id),
    refetchInterval: scanning ? 2_500 : 5_000,
  });

  const stopScanner = useCallback(() => {
    generation.current++;
    if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setOpening(false);
    setScanning(false);
  }, []);

  useEffect(() => () => stopScanner(), [stopScanner]);
  useEffect(() => {
    stopScanner();
  }, [requestedEventId, requestedSessionId, stopScanner]);

  const refreshAttendance = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["desk-roster"] });
    if (!selectedSession?.id)
      void queryClient.invalidateQueries({ queryKey: ["attendance-context"] });
    if (selectedSession?.id) {
      void queryClient.invalidateQueries({
        queryKey: ["attendance-session-state", selectedSession.id],
      });
    }
  }, [queryClient, selectedSession?.id]);

  const submitTicket = useCallback(
    async (value: string, camera = false, memberProof?: string) => {
      const id = ticketIdFromScan(value) || value.trim();
      if (!id || busyRef.current) return;
      if (!selectedEvent) {
        setFeedback({
          kind: "error",
          title: "Select an event",
          message: "No check-in assignment is selected.",
        });
        return;
      }
      if (selectedEvent.mode === "sessions" && !selectedSession) {
        setFeedback({
          kind: "error",
          title: "Select a session",
          message: "Session attendance requires an explicit session.",
        });
        return;
      }
      if (!navigator.onLine) {
        setFeedback({
          kind: "offline",
          title: "Offline — not admitted yet",
          message: "Nothing was sent and nothing is queued on this device.",
          recovery:
            "Reconnect, then scan the same ticket again. Admission is only confirmed when a success result shows.",
        });
        stopScanner();
        return;
      }
      busyRef.current = true;
      setSubmitting(true);
      setTicketId(id);
      setFeedback(null);
      try {
        if (selectedEvent.mode === "sessions" && selectedSession) {
          const result = await recordSessionAttendance({
            memberProof,
            ticketId: id,
            eventId: selectedEvent.id,
            sessionId: selectedSession.id,
            idempotencyKey: idempotencyKey(getDeviceId(), selectedSession.id),
            deviceId: getDeviceId(),
          });
          const next: ScanFeedback = {
            kind: result.replayed ? "duplicate" : "success",
            decision: result.replayed ? "Retry confirmed" : "Recorded",
            title:
              result.registration.userName ||
              (result.replayed ? "Already recorded" : "Attendance recorded"),
            message: result.replayed
              ? "This same scan was retried — it was already recorded once. Admit this person; do not scan again."
              : `Attendance recorded · ${result.registration.sessionTitle} · ${result.presentCount} present`,
            recovery: result.replayed
              ? "Network replay of the same scan: exactly one record exists, so admission is confirmed."
              : undefined,
            ticketId: result.registration.ticketId,
            userName: result.registration.userName,
            occurredAt: result.registration.occurredAt,
          };
          setFeedback(next);
          operatorFeedback(next.kind);
        } else {
          const result = await checkInWorkspaceTicket(id, selectedEvent.id);
          const registration = result.registration;
          const next: ScanFeedback = {
            kind: "success",
            decision: "Recorded",
            title: registration?.userName || "Checked in",
            message: "Attendance recorded",
            ticketId: registration?.ticketId,
            userName: registration?.userName,
            occurredAt: registration?.checkedInAt || undefined,
          };
          setFeedback(next);
          operatorFeedback("success");
        }
        setTicketId("");
        refreshAttendance();
      } catch (error) {
        if (camera) stopScanner();
        const parsed = attendanceRequestError(error);
        if (parsed.code === "MEMBER_PROOF_REQUIRED") {
          setFeedback({kind:"review", title:"Verify IEEE membership",message:parsed.message, ticketId:id,verifyFor:selectedSession?.id});
          return;
        }
        const next = feedbackFromError(error);
        setFeedback(next);
        operatorFeedback(
          next.kind === "duplicate" || next.kind === "wrong"
            ? next.kind
            : "error",
        );
      } finally {
        busyRef.current = false;
        setSubmitting(false);
        if (!camera && !memberProof)
          window.requestAnimationFrame(() => {
            ticketInputRef.current?.focus();
            ticketInputRef.current?.select();
          });
      }
    },
    [refreshAttendance, selectedEvent, selectedSession, stopScanner],
  );

  // Decode on device. A screenshot must be reviewed before it records attendance.
  const readImage = async (file: File) => {
    stopScanner();
    const revision = generation.current;
    setReading(true);
    setFeedback(null);
    setTicketId("");
    setCameraError("");
    try {
      if (file.size > 10 * 1024 * 1024)
        throw Error("Choose a QR image smaller than 10 MB.");
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx)
          throw Error("Image reader unavailable. Enter the ticket below.");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const { default: decode } = await import("jsqr");
        if (revision !== generation.current) return;
        const id = ticketIdFromScan(
          decode(frame.data, frame.width, frame.height)?.data || "",
        );
        if (!id)
          throw Error(
            "No ticket QR found. Crop closer to the code or enter it below.",
          );
        setTicketId(id);
        window.requestAnimationFrame(() => ticketInputRef.current?.focus());
        setFeedback({
          kind: "review",
          title: "Review ticket",
          message:
            "QR read. Verify the event and choose Record below. Not checked in yet.",
        });
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (revision === generation.current)
        setCameraError(
          error instanceof Error ? error.message : "Unable to read this image.",
        );
    } finally {
      setReading(false);
    }
  };

  const startScanner = async () => {
    setCameraError("");
    setFeedback(null);
    if (!selectedEvent) {
      setCameraError("Select an assigned event before opening the camera.");
      return;
    }
    if (selectedEvent.mode === "sessions" && !selectedSession) {
      setCameraError("Select an attendance session before opening the camera.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera QR scanning is not supported by this browser. Use ticket entry below.",
      );
      return;
    }
    const token = ++generation.current;
    setOpening(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (token !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (token === generation.current) {
          stopScanner();
          setCameraError("Camera disconnected. Reopen it or enter a ticket.");
        }
      });
      streamRef.current = stream;
      setOpening(false);
      setScanning(true);
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview unavailable");
      video.srcObject = stream;
      await video.play();
      const detector = await qrReader();
      if (token !== generation.current) return;
      let errors = 0;
      const scan = async () => {
        if (streamRef.current !== stream || !videoRef.current) return;
        try {
          if (!busyRef.current) {
            const codes = await detector.detect(videoRef.current);
            if (streamRef.current !== stream) return;
            errors = 0;
            const id = codes
              .map((code) => ticketIdFromScan(code.rawValue))
              .find(Boolean);
            if (id) {
              const now = Date.now();
              const last = lastScanRef.current;
              if (last.ticketId !== id || now - last.at > 2500) {
                lastScanRef.current = { ticketId: id, at: now };
                await submitTicket(id, true);
                if (!streamRef.current) return;
                scanTimerRef.current = window.setTimeout(scan, 850);
                return;
              }
            }
          }
        } catch {
          if (++errors >= 5) {
            stopScanner();
            setCameraError(
              "Camera frames could not be read. Restart the camera or enter a ticket.",
            );
            return;
          }
        }
        scanTimerRef.current = window.setTimeout(scan, 220);
      };
      scanTimerRef.current = window.setTimeout(scan, 220);
    } catch (error) {
      if (token !== generation.current) return;
      stopScanner();
      setCameraError(cameraErrorMessage(error));
    }
  };

  const correctionMutation = useMutation({
    mutationFn: ({ state, note }: { state: CorrectionState; note: string }) =>
      correctSessionAttendance({
        registrationId: state.row.registrationId,
        sessionId: selectedSession?.id || "",
        action: state.action,
        note,
        deviceId: getDeviceId(),
      }),
    onSuccess: (result) => {
      setCorrection(null);
      setCorrectionNote("");
      refreshAttendance();
      setFeedback({
        kind: "success",
        decision: "Correction saved",
        title: result.present ? "Attendance restored" : "Attendance corrected",
        message: "The correction was appended to the attendance history.",
      });
      operatorFeedback("success");
    },
    onError: (error) => {
      const parsed = attendanceRequestError(error);
      setFeedback({
        kind: "error",
        title: "Correction failed",
        message: parsed.message,
      });
    },
  });

  const chooseEvent = (eventId: string) => {
    stopScanner();
    setTicketId("");
    const event = events.find((row) => row.id === eventId);
    const next = new URLSearchParams(searchParams);
    next.set("event", eventId);
    const session =
      event?.mode === "sessions"
        ? (event.sessions.find(
            (row) => row.attendanceEnabled && row.checkInEnabled,
          ) ?? event.sessions[0])
        : undefined;
    if (session) next.set("session", session.id);
    else next.delete("session");
    setSearchParams(next, { replace: true });
    setFeedback(null);
  };
  const chooseSession = (sessionId: string) => {
    setTicketId("");
    stopScanner();
    const next = new URLSearchParams(searchParams);
    next.set("session", sessionId);
    setSearchParams(next, { replace: true });
    setFeedback(null);
  };

  const presentCount =
    selectedEvent?.mode === "sessions"
      ? (sessionState.data?.session.presentCount ??
        selectedSession?.presentCount ??
        0)
      : (selectedEvent?.checkedInCount ?? 0);
  const scanDisabled =
    !selectedEvent ||
    Boolean(requestedSessionId && !selectedSession) ||
    !selectedEvent.checkInEnabled ||
    selectedEvent.status !== "published" ||
    (selectedEvent.mode === "sessions" &&
      (!selectedSession ||
        !selectedSession.attendanceEnabled ||
        !selectedSession.checkInEnabled));

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const offline = () => {
      setIsOnline(false);
      stopScanner();
      setCameraError(
        "Offline. Scanning stopped. Verify the last ticket before retrying.",
      );
    };
    const online = () => {
      setIsOnline(true);
      setCameraError("");
      void queryClient.invalidateQueries({ queryKey: ["attendance-context"] });
    };
    const onVisibility = () => {
      if (document.hidden) stopScanner();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    if (scanDisabled || context.isError) stopScanner();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [scanDisabled, context.isError, stopScanner, queryClient]);
  const feedbackIcon =
    feedback?.kind === "review" ? (
      <QrCode />
    ) : feedback?.kind === "success" ? (
      <CheckCircle2 className="h-5 w-5 text-success" />
    ) : feedback?.kind === "duplicate" ? (
      <RefreshCw className="h-5 w-5 text-warning" />
    ) : feedback?.kind === "wrong" ? (
      <CircleAlert className="h-5 w-5 text-warning" />
    ) : (
      <XCircle className="h-5 w-5 text-danger" />
    );

  return (
    <div className="scan-desk space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1>Attendance console</h1>
        <div className="text-center">
          <span>Present</span>
          <p className="text-3xl font-semibold">
            {context.isError || sessionState.isError ? "—" : presentCount}
          </p>
        </div>
      </div>
      <details className="rounded-xl border p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Gate checklist and connection problems</summary>
        <ol className="mt-2 list-decimal space-y-2 pl-5">
          <li>Verify the event and session before scanning. If the camera is unavailable, enter the ticket ID manually.</li>
          <li>Only a recorded check-in confirms entry. A repeat ticket is not another admission. Check recent attendance before correcting a mistake.</li>
          <li>If the connection drops, stop parallel lanes and refer attendees to the lead desk. Reconcile the last scan on reconnect. Offline checks cannot detect duplicates on other devices.</li>
        </ol>
      </details>
      {!isOnline && (
        <span role="status" className="font-semibold text-danger">
          Offline — scans are not queued
        </span>
      )}
      {cameraError && (
        <p role="alert" className="text-danger font-semibold">
          {cameraError}
          <button
            type="button"
            className="block mt-2 underline text-foreground"
            onClick={() => ticketInputRef.current?.focus()}
          >
            Enter ticket manually
          </button>
        </p>
      )}
      {context.isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading your check-in assignments…
          </CardContent>
        </Card>
      ) : context.isError ? (
        <Card className="border-danger/30">
          <CardContent className="p-6 text-sm text-danger">
            Could not load check-in assignments.
          </CardContent>
        </Card>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <ScanLine className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 font-medium">No check-in assignments</p>
            <p className="mt-1 text-sm text-muted-foreground">
              An event lead or branch organizer must assign check-in access
              first.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {selectedEvent && requestedSessionId && !selectedSession && <p role="alert" className="text-sm">This checkpoint is no longer available. <button className="underline" onClick={() => chooseEvent(selectedEvent.id)}>Load current checkpoint</button></p>}
          {!selectedEvent && <p role="alert" className="text-sm">This event is unavailable. Choose a different event to continue.</p>}
          <Card>
            <CardContent
              aria-label="Current check-in context"
              className="grid gap-3 p-3 sm:grid-cols-2 items-end"
            >
              <div className="grid gap-1.5">
                <Label>Assigned event</Label>
                <Select
                  disabled={submitting}
                  value={selectedEvent?.id || ""}
                  onValueChange={chooseEvent}
                >
                  <SelectTrigger aria-label="Assigned event">
                    <SelectValue placeholder="Choose event" />
                  </SelectTrigger>
                  <SelectContent>
                    {events.map((event) => (
                      <SelectItem key={event.id} value={event.id}>
                        {event.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>
                  {selectedEvent?.mode === "sessions"
                    ? "Attendance session"
                    : "Venue"}
                </Label>
                {selectedEvent?.mode === "sessions" ? (
                  <Select
                    disabled={submitting}
                    value={selectedSession?.id || ""}
                    onValueChange={chooseSession}
                  >
                    <SelectTrigger aria-label="Attendance session">
                      <SelectValue placeholder="Choose session" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedEvent.sessions.map((session) => (
                        <SelectItem
                          key={session.id}
                          value={session.id}
                          disabled={!session.attendanceEnabled}
                        >
                          {session.title}
                          {session.attendanceEnabled && session.checkInEnabled ? "" : " · scanner paused"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="flex h-10 items-center rounded-md border border-border bg-muted/30 px-3 text-sm text-muted-foreground">
                    {selectedEvent?.venue || "Single check-in"}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {selectedEvent &&
            (selectedEvent.status !== "published" ||
              !selectedEvent.checkInEnabled) && (
              <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-muted-foreground">
                Scanning is paused because this event is{" "}
                {selectedEvent.status !== "published"
                  ? selectedEvent.status
                  : "not check-in enabled"}
                .{canCorrect && " Attendance corrections remain available where permitted."}
              </div>
            )}
          {selectedSession &&
            (!selectedSession.attendanceEnabled ||
              !selectedSession.checkInEnabled) && (
              <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-muted-foreground">
                {selectedSession.attendanceEnabled?"Scanning":"Attendance"} is off for <strong className="text-foreground">{selectedSession.title}</strong>.{" "}
                {canCorrect && selectedEvent && <Link className="font-semibold underline" to={selectedEvent.festival?"/admin/infinia":`/admin/events/${selectedEvent.id}?tab=attendance`}>{selectedEvent.festival?"Manage workshop scanners":"Manage attendance"}</Link>}
              </div>
            )}

          <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-4">
              {feedback && (
                <Card
                  role={
                    feedback.kind !== "review" && feedback.kind !== "success"
                      ? "alert"
                      : "status"
                  }
                  aria-live={
                    feedback.kind !== "review" && feedback.kind !== "success"
                      ? "assertive"
                      : "polite"
                  }
                  className={`scan-result ${feedback.kind === "success" ? "border-success/30 bg-success/5 backdrop-blur-sm" : feedback.kind === "error" || feedback.kind === "invalid" || feedback.kind === "offline" || feedback.kind === "unknown" ? "border-danger/30 bg-danger/5 backdrop-blur-sm" : "border-warning/30 bg-warning/5 backdrop-blur-sm"}`}
                >
                  <CardContent className="flex items-start gap-3 p-5">
                    {feedbackIcon}
                    <div className="min-w-0 flex-1">
                      <p className="mb-2 font-mono text-xs font-bold uppercase tracking-widest">{feedback.decision ?? (feedback.kind === "review" ? "Not yet recorded" : feedback.kind === "duplicate" ? "Stop · Already present" : "Hold · Verify before entry")}</p>
                      <p className="text-2xl font-semibold">{feedback.title}</p>
                      <p className="mt-1 text-base font-semibold">
                        {feedback.message}
                      </p>
                      {feedback.recovery && (
                        <p className="mt-1 text-sm text-foreground/80">
                          {feedback.recovery}
                        </p>
                      )}
                      {feedback.verifyFor && feedback.verifyFor === selectedSession?.id && feedback.ticketId === ticketId && (
                        <form className="mt-3 grid max-w-sm gap-2 animate-in fade-in slide-in-from-bottom-1 motion-reduce:animate-none" onSubmit={e=>{
                          e.preventDefault();
                          void submitTicket(ticketId,false,String(new FormData(e.currentTarget).get("proof")));
                        }}>
                          <Input aria-label="IEEE number on current card" placeholder="Number on current card" name="proof" autoComplete="off" inputMode="numeric" pattern="[0-9]{8,9}" maxLength={9} required />
                          <Button type="submit" disabled={submitting}>Card and ID match · Admit</Button>
                        </form>
                      )}
                      {feedback.ticketId && (
                        <p className="mt-2 font-mono text-xs text-muted-foreground">
                          {feedback.ticketId}
                        </p>
                      )}
                      {feedback.occurredAt && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatDateTime(feedback.occurredAt)}
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
              <div className="camera relative overflow-hidden rounded-xl">
                <video
                  ref={videoRef}
                  className={
                    scanning ? "aspect-video w-full object-cover" : "hidden"
                  }
                  muted
                  playsInline
                />
                {!scanning && (
                  <div className="flex aspect-video items-center justify-center text-center text-sm text-muted-foreground">
                    <div>
                      <QrCode className="mx-auto mb-3 h-12 w-12" />
                      Scan a ticket QR
                      <br />
                      <span className="text-xs text-muted-foreground">
                        Continuous mode stays open after each scan
                      </span>
                    </div>
                  </div>
                )}
                {scanning && (
                  <div
                    className="pointer-events-none absolute inset-[14%] rounded-2xl border-2 border-primary"
                    aria-hidden="true"
                  />
                )}
              </div>
              <Button
                type="button"
                onClick={scanning || opening ? stopScanner : startScanner}
                disabled={
                  !scanning && !opening &&
                  (!isOnline || scanDisabled || submitting || reading)
                }
                className="w-full min-h-14 gap-2 text-base"
              >
                {scanning ? <CameraOff /> : <Camera />}
                {opening ? "Cancel camera request" : scanning ? "Stop camera" : "Start continuous scan"}
              </Button>
              {!scanning && !opening && (
                <label className="bd-photo">
                  <ImagePlus size={18} />
                  {reading ? "Reading QR…" : "Read QR from image"}
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={submitting || scanDisabled || reading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void readImage(file);
                    }}
                  />
                </label>
              )}
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">Manual ticket entry</p>
                      <p className="text-xs text-muted-foreground">
                        Enter the code printed below the QR.
                      </p>
                    </div>
                    {submitting && (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <div className="relative flex-1">
                      <label htmlFor="checkin-ticket-id" className="sr-only">
                        Ticket ID
                      </label>
                      <ScanLine className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="checkin-ticket-id"
                        ref={ticketInputRef}
                        placeholder="TKT-…"
                        value={ticketId}
                        onChange={(event) => setTicketId(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter")
                            void submitTicket(ticketId);
                        }}
                        className="pl-9 font-mono"
                        disabled={opening || reading || submitting || scanDisabled}
                      />
                    </div>
                    <Button
                      onClick={() => void submitTicket(ticketId)}
                      disabled={opening || !ticketId.trim() || submitting || scanDisabled}
                    >
                      Record
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              {selectedSession && (
                <p>
                  {selectedSession.venue || selectedEvent?.venue} ·{" "}
                  {formatDateTime(selectedSession.startsAt)}
                </p>
              )}
              {selectedEvent && (
                <Roster
                  key={`${selectedEvent.id}:${selectedSession?.id}`}
                  event={selectedEvent.id}
                  session={selectedSession?.id || ""}
                />
              )}
              {selectedEvent?.mode === "sessions" && (
                <Card>
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium">Recent scans</p>
                        <p className="text-xs text-muted-foreground">
                          Latest 20 records for this session.
                        </p>
                      </div>
                      {sessionState.isFetching && (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      )}
                    </div>
                    <div className="mt-4 space-y-2">
                      {sessionState.isError ? (
                        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-muted-foreground">
                          Could not refresh recent attendance. Existing scans
                          are not changed; retry the page before making a
                          correction.
                        </div>
                      ) : sessionState.data?.recent.length ? (
                        sessionState.data.recent.map((row) => (
                          <div
                            key={row.id}
                            className="rounded-xl border border-border p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold">
                                  {row.userName || "Unnamed attendee"}
                                </p>
                                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                  {row.ticketId}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {formatDateTime(row.occurredAt)} ·{" "}
                                  {row.type.replaceAll("_", " ")}
                                </p>
                              </div>
                              {canCorrect && row.isLatestForRegistration && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 shrink-0 gap-1.5 text-xs"
                                  onClick={() => {
                                    setCorrection({
                                      row,
                                      action: row.present
                                        ? "manual_remove"
                                        : "manual_add",
                                    });
                                    setCorrectionNote("");
                                  }}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  {row.present ? "Correct" : "Restore"}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                          No attendance recorded for this session yet.
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </>
      )}

      <Dialog
        open={Boolean(correction)}
        onOpenChange={(open) => {
          if (!open) {
            setCorrection(null);
            setCorrectionNote("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {correction?.action === "manual_remove"
                ? "Correct attendance"
                : "Restore attendance"}
            </DialogTitle>
            <DialogDescription>
              Attendance history is never rewritten. This creates a new
              correction record and keeps the original scan for audit.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="attendance-correction-note">Reason *</Label>
            <Textarea
              id="attendance-correction-note"
              value={correctionNote}
              onChange={(event) => setCorrectionNote(event.target.value)}
              rows={4}
              placeholder="Example: scanned the wrong attendee at the desk"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCorrection(null);
                setCorrectionNote("");
              }}
              disabled={correctionMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={
                correction?.action === "manual_remove"
                  ? "destructive"
                  : "default"
              }
              disabled={
                !correction ||
                !correctionNote.trim() ||
                correctionMutation.isPending
              }
              onClick={() =>
                correction &&
                correctionMutation.mutate({
                  state: correction,
                  note: correctionNote.trim(),
                })
              }
            >
              {correctionMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Append correction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const meta = () => adminMeta("Check-in");
