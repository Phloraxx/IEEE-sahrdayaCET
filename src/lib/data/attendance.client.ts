import { getRecordsClient } from "@/lib/records-client";

export interface AttendanceSession {
  id: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  venue: string;
  sortOrder: number;
  attendanceEnabled: boolean;
  checkInEnabled: boolean;
  requiredForCertificate: boolean;
  attendanceWeight: number;
  presentCount: number;
}

export interface AttendanceQualificationStatus {
  locked: boolean;
  version: number;
  lockedAt: string;
  lockedBy: string;
  requiredSessionCount: number;
  sessionCount: number;
  snapshot?: {
    version?: number;
    lockedAt?: string;
    rule?: string;
    sessions?: Array<{
      id: string; title: string; startsAt?: string; endsAt?: string;
      attendanceEnabled: boolean; requiredForCertificate: boolean; attendanceWeight: number;
    }>;
  };
  idempotent?: boolean;
}

export interface AttendanceSessionsResponse {
  mode: "legacy" | "sessions";
  sessions: AttendanceSession[];
  qualification: AttendanceQualificationStatus;
}

export interface AttendanceSessionInput {
  title: string;
  startsAt: string;
  endsAt?: string;
  venue?: string;
  sortOrder?: number;
  attendanceEnabled?: boolean;
  checkInEnabled?: boolean;
  requiredForCertificate?: boolean;
  attendanceWeight?: number;
}

export interface AttendanceContextEvent {
  id: string;
  title: string;
  date: string;
  endDate: string;
  venue: string;
  status: string;
  checkInEnabled: boolean;
  checkedInCount: number;
  mode: "legacy" | "sessions";
  sessions: AttendanceSession[];
}

export interface AttendanceRecentRow {
  id: string;
  registrationId: string;
  ticketId: string;
  userName: string;
  type: "present" | "entry" | "exit" | "manual_add" | "manual_remove" | string;
  occurredAt: string;
  source: string;
  present: boolean;
  isLatestForRegistration: boolean;
}

export interface AttendanceCheckInResponse {
  success: boolean;
  replayed: boolean;
  message: string;
  registration: {
    id: string;
    ticketId: string;
    userName: string;
    eventId: string;
    eventTitle: string;
    sessionId: string;
    sessionTitle: string;
    occurredAt: string;
  };
  presentCount: number;
}

export interface AttendanceRequestError {
  code: string;
  message: string;
}

export function attendanceRequestError(error: unknown): AttendanceRequestError {
  if (error && typeof error === "object") {
    const response = (error as { response?: { code?: unknown; error?: unknown; message?: unknown } }).response;
    const code = typeof response?.code === "string" ? response.code : "";
    const message = typeof response?.error === "string"
      ? response.error
      : typeof response?.message === "string"
        ? response.message
        : "";
    if (code || message) return { code, message: message || "Attendance request failed" };
  }
  return {
    code: "",
    message: error instanceof Error && error.message ? error.message : "Attendance request failed",
  };
}

export async function listEventAttendanceSessions(eventId: string) {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/attendance/sessions`, {}) as Promise<AttendanceSessionsResponse>;
}

export async function createAttendanceSession(eventId: string, input: AttendanceSessionInput) {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/attendance/sessions`, {
    method: "POST",
    body: input,
  }) as Promise<{ session: AttendanceSession }>;
}

export async function updateAttendanceSession(sessionId: string, input: Partial<AttendanceSessionInput>) {
  return getRecordsClient().send(`/api/event-sessions/${encodeURIComponent(sessionId)}`, {
    method: "PUT",
    body: input,
  }) as Promise<{ session: AttendanceSession }>;
}

export async function deleteAttendanceSession(sessionId: string) {
  return getRecordsClient().send(`/api/event-sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  }) as Promise<{ deleted: boolean }>;
}

export async function getAttendanceContext() {
  return getRecordsClient().send("/api/workspace/attendance/context", {}) as Promise<{ events: AttendanceContextEvent[] }>;
}

export async function getAttendanceSessionState(sessionId: string) {
  return getRecordsClient().send(`/api/workspace/attendance/sessions/${encodeURIComponent(sessionId)}/state`, {}) as Promise<{
    session: AttendanceSession;
    recent: AttendanceRecentRow[];
  }>;
}

export async function recordSessionAttendance(input: {
  ticketId: string;
  eventId: string;
  sessionId: string;
  idempotencyKey: string;
  deviceId?: string;
}) {
  return getRecordsClient().send("/api/workspace/attendance/check-in", {
    method: "POST",
    body: input,
  }) as Promise<AttendanceCheckInResponse>;
}

export async function correctSessionAttendance(input: {
  registrationId: string;
  sessionId: string;
  action: "manual_add" | "manual_remove";
  note: string;
  deviceId?: string;
}) {
  return getRecordsClient().send("/api/workspace/attendance/correct", {
    method: "POST",
    body: input,
  }) as Promise<{
    corrected: boolean;
    recordId: string;
    present: boolean;
    occurredAt: string;
    presentCount: number;
  }>;
}

export async function lockAttendanceQualification(eventId: string, note = "") {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/attendance/qualification/lock`, {
    method: "POST", body: { note },
  }) as Promise<{ qualification: AttendanceQualificationStatus }>;
}

export async function reopenAttendanceQualification(eventId: string, note = "") {
  return getRecordsClient().send(`/api/events/${encodeURIComponent(eventId)}/attendance/qualification/reopen`, {
    method: "POST", body: { note },
  }) as Promise<{ qualification: AttendanceQualificationStatus }>;
}
