import { query, withTransaction } from "@/lib/db.server";
import { edition } from "@/lib/festival";
import { account } from "./account.server";

// An opt-in for organiser follow-up, never a reservation or a waitlist offer.
export async function setInterest(userId: string, join: boolean) {
  return withTransaction(async () => {
    if (!join) {
      await query(
        "DELETE FROM festival_interest WHERE edition=? AND user_id=?",
        [edition, userId],
      );
      return { message: "You’re off the interest list." };
    }
    const state = await account(userId);
    if (!state.canExpressInterest)
      return {
        message:
          "Pass availability has changed. Check your current status below.",
      };
    await query(
      "INSERT OR IGNORE INTO festival_interest(edition,user_id) VALUES(?,?)",
      [edition, userId],
    );
    return { message: "Interest saved. No payment or reservation was made." };
  });
}

export async function interestReport(eventId: string) {
  return (
    await query<{ name: string; email: string }>(
      `SELECT coalesce(u.display_name,u.name,'') name,u.email
     FROM festival_interest i JOIN users u ON u.id=i.user_id
     JOIN festival_editions f ON f.id=i.edition
     WHERE f.event_id=? AND NOT EXISTS (
       SELECT 1 FROM registrations r WHERE r.user_id=i.user_id AND r.event_id=f.event_id
       AND r.registration_status IN ('confirmed','pending')
     ) AND NOT EXISTS (
       SELECT 1 FROM event_waitlist w WHERE w.user_id=i.user_id AND w.event_id=f.event_id
       AND w.status IN ('waiting','offered')
     ) ORDER BY i.created_at,i.user_id`,
      [eventId],
    )
  ).rows;
}
