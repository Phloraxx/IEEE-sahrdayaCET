import { getRecordsClient } from "@/lib/records-client";

export type HealthSeverity = "critical" | "warning";

export interface DataHealthIssue {
  id: string;
  severity: HealthSeverity;
  category: string;
  title: string;
  detail: string;
  href?: string;
}

export interface DataHealthReport {
  issues: DataHealthIssue[];
  checkedAt: string;
  counts: {
    users: number;
    events: number;
    registrations: number;
    societies: number;
    organizationAssignments: number;
    paymentAttempts: number;
    auditLogEntries: number;
  };
  integrity: string;
  foreignKeyViolations: number;
  paidWithoutTicket: number;
}

/**
 * `GET /api/admin/data-health`.
 *
 * There is deliberately no client-side role check: the session cookie is
 * HttpOnly, so the browser cannot read a role. The server enforces `reports.view`
 * and answers 403, which is the only signal that matters.
 */
export async function getAdminDataHealth(): Promise<DataHealthReport> {
  const client = getRecordsClient();
  return client.send("/api/admin/data-health", { method: "GET" }) as Promise<DataHealthReport>;
}
