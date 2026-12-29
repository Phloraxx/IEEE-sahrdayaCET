import { query } from "@/lib/db.server";
import { infiniaPilot } from "@/server/payments/paygate";
import { isValidEmail } from "./policy";
import type { OutboxRow } from "./types";

// No global live-mode override. Recheck the account, registration and provider
// at claim AND send. Do not release old simulated tickets or arbitrary resends.
export function pilotMailEnabled() {
  return (
    infiniaPilot("infinia-3-staging") &&
    process.env.MAIL_DELIVERY_MODE === "allowlist"
  );
}
export async function pilotTicket(row: OutboxRow) {
  if (
    !pilotMailEnabled() ||
    row.kind !== "ticket" ||
    !row.registration_id ||
    !isValidEmail(row.recipient ?? "")
  )
    return false;
  const { rows } = await query(
    `SELECT 1 FROM registrations r JOIN users u ON r.user_id=u.id
 WHERE r.id=? AND r.event_id='infinia-3-staging' AND r.registration_status='confirmed'
 AND r.payment_status='paid' AND r.user_email=? AND lower(u.email)=lower(r.user_email)
 AND u.email_verified=1 AND json_extract(r.payment_data,'$.infiniaPilot')=1
 AND json_extract(r.payment_data,'$.providerStatus')='paid'
 AND coalesce(json_extract(r.payment_data,'$.manualReview'),0)=0`,
    [row.registration_id, row.recipient],
  );
  return !!rows.length;
}
