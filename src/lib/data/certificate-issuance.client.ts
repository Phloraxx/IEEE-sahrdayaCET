import { getRecordsClient } from "@/lib/records-client";

export type CertificateAudienceType = "selected" | "checked_in" | "confirmed" | "attendance_qualified";

export interface CertificateCandidate {
  id: string;
  name: string;
  email: string;
  registrationStatus: string;
  checkedIn: boolean;
}

/** An event volunteer: no registration, keyed by the volunteer row instead. */
export interface CertificateVolunteer {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
}

export interface CertificateAttendanceQualification {
  available: boolean;
  qualified: boolean;
  version: number;
  rule: string;
  reason: string;
  requiredSessionCount: number;
  requiredPresentCount: number;
  totalWeight: number;
  attendedWeight: number;
  sessions: Array<{
    id: string; title: string; requiredForCertificate: boolean; attendanceWeight: number; present: boolean;
  }>;
}

export interface CertificateAudienceRecipient {
  id: string;
  name: string;
  email: string;
  source?: "registration" | "volunteer";
  emailEligible: boolean;
  checkedIn: boolean;
  checkedInAt: string;
  qualification?: CertificateAttendanceQualification | null;
}

export interface CertificateRenderWarning {
  registrationId: string;
  name: string;
  code: "auto_fit" | "likely_overflow" | "font_coverage_review" | string;
  severity: "medium" | "high" | string;
  message: string;
}

export interface CertificateAudienceExclusion {
  id: string;
  name: string;
  email: string;
  reason: "cancelled" | "missing_name" | "already_issued" | "not_found" | "inactive" | "attendance_not_qualified" | string;
  qualification?: CertificateAttendanceQualification;
}

export interface CertificateAudiencePreview {
  template: { id: string; name: string; version: number; certificateType: string; contentHash: string };
  audienceType: CertificateAudienceType;
  audienceConfig: { registrationIds?: string[]; volunteerIds?: string[] };
  audienceFingerprint: string;
  qualification?: { version: number; rule: string; requiredSessionCount: number; lockedAt: string } | null;
  recipientCount: number;
  emailEligibleCount: number;
  missingEmailCount: number;
  renderWarnings: CertificateRenderWarning[];
  recipients: CertificateAudienceRecipient[];
  excluded: CertificateAudienceExclusion[];
}

export interface CertificateBatchResult {
  id: string;
  eventId: string;
  templateId: string;
  audienceType: CertificateAudienceType;
  audienceFingerprint: string;
  status: string;
  recipientCount: number;
  issuedCount: number;
  emailEligibleCount: number;
  missingEmailCount: number;
  issuedAt: string;
  note: string;
}

export interface CertificateSummary {
  id: string;
  registrationId: string | null;
  volunteerId?: string | null;
  recipientName: string;
  recipientEmail: string;
  credentialId: string;
  status: string;
}

export interface CertificateIssueResult {
  idempotent: boolean;
  batch: CertificateBatchResult;
  certificates: CertificateSummary[];
}

export async function listCertificateCandidates(eventId: string) {
  return getRecordsClient().send(
    `/api/events/${encodeURIComponent(eventId)}/certificates/candidates`,
    {},
  ) as Promise<{ candidates: CertificateCandidate[]; volunteers: CertificateVolunteer[] }>;
}

export async function previewCertificateAudience(
  eventId: string,
  input: { templateId: string; audienceType: CertificateAudienceType; audienceConfig?: { registrationIds?: string[] } },
) {
  return getRecordsClient().send(
    `/api/events/${encodeURIComponent(eventId)}/certificates/audience/preview`,
    { method: "POST", body: input },
  ) as Promise<CertificateAudiencePreview>;
}

export async function issueCertificates(
  eventId: string,
  input: {
    templateId: string;
    audienceType: CertificateAudienceType;
    audienceConfig?: { registrationIds?: string[]; volunteerIds?: string[] };
    audienceFingerprint: string;
    note?: string;
  },
) {
  return getRecordsClient().send(
    `/api/events/${encodeURIComponent(eventId)}/certificates/issue`,
    { method: "POST", body: input },
  ) as Promise<CertificateIssueResult>;
}
