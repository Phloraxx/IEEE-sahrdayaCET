/**
 * Remove every row, session and upload the staging audit created.
 * Runs inside the web container (the database is owned by the container uid).
 */
const { DatabaseSync } = require("node:sqlite");
const { execFileSync } = require("node:child_process");

// The live database is wherever the container's SQLITE_PATH points; the
// Dokploy-era /app/data/portal.db is a stale file the app no longer opens.
const db = new DatabaseSync(process.env.SQLITE_PATH || "/app/data/portal.db");
const testEvents = ["a0000000-0000-4000-8000-000000000001", "stgtest-event-0000-0000-000000000001"];
const user = db.prepare("SELECT id FROM users WHERE email=?").get("staging-audit-user@example.invalid");

function delRegistration(id) {
  db.prepare("DELETE FROM notification_outbox WHERE registration_id=?").run(id);
  db.prepare("DELETE FROM payments WHERE registration_id=?").run(id);
  db.prepare("DELETE FROM registration_cancellation_requests WHERE registration_id=?").run(id);
  db.prepare("DELETE FROM attendance_records WHERE registration_id=?").run(id);
  db.prepare("DELETE FROM registrations WHERE id=?").run(id);
}

for (const eventId of testEvents) {
  for (const row of db.prepare("SELECT id FROM registrations WHERE event_id=?").all(eventId)) delRegistration(row.id);
}
if (user) {
  for (const row of db.prepare("SELECT id FROM registrations WHERE user_id=?").all(user.id)) delRegistration(row.id);
}
for (const eventRow of db.prepare("SELECT id FROM events WHERE slug LIKE 'staging-audit-%' OR id IN (?,?)").all(...testEvents)) {
  for (const row of db.prepare("SELECT id FROM registrations WHERE event_id=?").all(eventRow.id)) delRegistration(row.id);
  db.prepare("DELETE FROM admin_audit_log WHERE entity_id=?").run(eventRow.id);
  db.prepare("DELETE FROM admin_audit_log WHERE event_id=?").run(eventRow.id);
  db.prepare("DELETE FROM events WHERE id=?").run(eventRow.id);
}
if (user) {
  db.prepare("DELETE FROM admin_audit_log WHERE actor_id=?").run(user.id);
  db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
  db.prepare("DELETE FROM users WHERE id=?").run(user.id);
}
db.prepare("DELETE FROM sessions WHERE user_agent LIKE 'staging-test%'").run();

for (const society of db.prepare("SELECT id FROM societies WHERE slug LIKE 'staging-audit-%'").all()) {
  db.prepare("DELETE FROM admin_audit_log WHERE entity_id=?").run(society.id);
  db.prepare("DELETE FROM societies WHERE id=?").run(society.id);
  try { execFileSync("rm", ["-rf", `/app/data/uploads/societies/${society.id}`]); } catch { /* absent */ }
}
for (const member of db.prepare("SELECT id FROM execom WHERE name='Staging Audit Member'").all()) {
  db.prepare("DELETE FROM admin_audit_log WHERE entity_id=?").run(member.id);
}
db.prepare("DELETE FROM execom WHERE name='Staging Audit Member'").run();

// Rows from runs that died before their cleanup, or from the pre-audit-log
// cleanup: identify them by the fixture names in their before/after images.
db.prepare(`DELETE FROM admin_audit_log
  WHERE (entity_type='society' AND (after LIKE '%Staging Audit Society%' OR before LIKE '%Staging Audit Society%'))
     OR (entity_type='execom_member' AND (after LIKE '%Staging Audit Member%' OR before LIKE '%Staging Audit Member%'))
     OR (entity_type='event' AND (after LIKE '%Staging Audit API Event%' OR before LIKE '%Staging Audit API Event%' OR after LIKE '%Staging Audit Event%' OR before LIKE '%Staging Audit Event%'))
     OR (entity_type='society' AND (after LIKE '%staging audit%' OR before LIKE '%staging audit%'))`).run();
db.close();
console.log("staging audit cleanup done");
