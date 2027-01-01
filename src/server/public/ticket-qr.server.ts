import { getTicketCheckInState } from "@/lib/event-lifecycle";
import { lookupTicket } from "./repo.server";

/** A confirmed booking and an admission code available for scanning are distinct. */
export async function ticketQrDetails(ticketId: string, now = Date.now()) {
  if (!/^TKT-[A-Z0-9_-]{6,100}$/i.test(ticketId))
    return { state: "unsupported" } as const;
  const row = await lookupTicket(ticketId);
  if (!row) return { state: "unavailable" } as const;
  const state = getTicketCheckInState(
    row.registration_status,
    {
      status: row.event_status,
      date: row.event_date,
      endDate: row.event_end_date,
      timeTbc: row.event_time_tbc === 1,
      // Display is independent of the scan desk switch. Admission still checks it.
      checkInEnabled: true,
      isDeleted: row.event_is_deleted === 1,
    },
    now,
  );
  return { state, eventId: row.event_id };
}

export async function ticketQrState(ticketId: string, now = Date.now()) {
  return (await ticketQrDetails(ticketId, now)).state;
}
