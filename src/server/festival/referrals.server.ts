import { query } from "@/lib/db.server";
import { fail } from "@/server/http/errors";
import { edition } from "@/lib/festival";

// Called only inside editFestival's audited, revision-checked transaction.
// Append-only: re-importing the same roster never moves an existing code.
export async function importReferrals(event: string, text: string) {
  const rows = text.split(/\r?\n/).filter((line) => line.trim());
  if (!rows.length || rows.length > 300)
    fail(400, "ROSTER", "Paste 1–300 names and email addresses.");
  const existing = (
    await query<{ code: string; email: string; name: string }>(
      "SELECT code,email,name FROM festival_referrals WHERE event_id=?",
      [event],
    )
  ).rows;
  const codes = new Set(existing.map((row) => row.code));
  const names = new Map(existing.map((row) => [row.email, row.name]));
  const added: string[] = [];
  for (const [i, line] of rows.entries()) {
    const fields = line.split(/[,\t]/);
    const name = fields[0]!.trim().replace(/\s+/g, " ");
    const email = fields[1]?.trim().toLowerCase() ?? "";
    const base = name
      .split(" ")[0]!
      .normalize("NFKD")
      .replace(/[^a-z0-9]/gi, "")
      .toUpperCase()
      .slice(0, 24);
    if (
      fields.length !== 2 ||
      !base ||
      name.length > 120 ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      fail(400, "ROSTER", `Check row ${i + 1}. Use name, email (no header).`);
    if (names.has(email)) {
      if (names.get(email) !== name)
        fail(
          409,
          "ROSTER",
          `Row ${i + 1}: email already belongs to a different name.`,
        );
      continue;
    }
    let code = base;
    for (let n = 2; codes.has(code); n++)
      code = base + String(n).padStart(2, "0");
    await query(
      "INSERT INTO festival_referrals(event_id,code,name,email) VALUES(?,?,?,?)",
      [event, code, name, email],
    );
    added.push(code);
    codes.add(code);
    names.set(email, name);
  }
  return added;
}

export async function knownReferral(event: string, code: string) {
  return (
    !code ||
    !!(
      await query(
        "SELECT 1 FROM festival_referrals WHERE event_id=? AND code=?",
        [event, code],
      )
    ).rows.length
  );
}

const paidPass = "r.registration_status='confirmed' AND r.payment_status='paid'";
const college = "json_extract(r.form_responses,'$.college')";
const totals = `
  coalesce(sum(CASE
    WHEN json_type(r.form_responses,'$.college') IS NOT 'text' OR trim(${college})='' THEN 0
    WHEN instr(lower(${college}), 'sahrdaya') > 0 THEN 1
    ELSE 2 END) FILTER (WHERE ${paidPass}), 0) AS points,
  count(*) FILTER (WHERE ${paidPass}) AS paid,
  count(*) FILTER (WHERE r.registration_status='pending' AND r.payment_status='pending') AS pending`;
const attribution = `LEFT JOIN registrations r ON r.event_id=f.event_id
  AND f.code=json_extract(r.form_responses,'$.referralCode')`;

export async function referralReport(event: string) {
  return (
    await query<{
      name: string;
      email: string;
      code: string;
      rank: number | null;
      points: number;
      paid: number;
      pending: number;
    }>(
      `SELECT *, CASE WHEN points>0 THEN rank() OVER (ORDER BY points DESC) END AS rank
       FROM (SELECT f.name, f.email, f.code, ${totals} FROM festival_referrals f
     ${attribution} WHERE f.event_id=? GROUP BY f.code) ORDER BY points DESC,code`,
      [event],
    )
  ).rows;
}

export async function myReferral(userId: string) {
  return (
    (
      await query<{ code: string; points: number; paid: number; pending: number }>(
        `SELECT f.code, ${totals} FROM users u
     JOIN festival_editions e ON e.id=?
     JOIN festival_referrals f ON f.event_id=e.event_id AND f.email=u.email
     ${attribution} WHERE u.id=? AND u.email_verified=1 GROUP BY f.code`,
        [edition, userId],
      )
    ).rows[0] ?? null
  );
}
