/**
 * Integration regressions for the 2026-12-07 remediation.
 *
 * Runs against a real SQLite file (fresh schema, real repositories) so each
 * assertion is about persisted state, not a mocked call. Kept separate from
 * `integration-db.mjs` so it owns its fixtures and can be run on its own.
 */

import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let passed = 0;
const failures = [];
function check(ok, label, detail) {
	if (ok) passed += 1;
	else {
		failures.push({ label, detail });
		console.log(`  FAIL ${label}${detail === undefined ? "" : `  (${JSON.stringify(detail)})`}`);
	}
}
async function expectThrow(fn, pattern, label) {
	try {
		await fn();
		check(false, label, "expected a throw, got none");
	} catch (error) {
		const code = String(error?.code ?? error?.message ?? "");
		check(pattern.test(code), label, code.slice(0, 160));
	}
}
function section(name) {
	console.log(`\n${name}`);
}

const workDir = mkdtempSync(join(tmpdir(), "ieee-remediation-"));
const dbPath = join(workDir, "test.db");
process.env.SQLITE_PATH = dbPath;
process.env.UPLOADS_DIR = join(workDir, "uploads");
process.env.APP_SECRET = "remediation-test-secret-at-least-32-bytes";
process.env.GOOGLE_CLIENT_ID = "test-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.APP_URL = "http://localhost:5173";
process.env.PAYGATE_URL = "https://paygate.remediation.test";
process.env.PAYGATE_API_KEY = "remediation-api-key-at-least-32-bytes-long";
process.env.PAYGATE_WEBHOOK_SECRET = "remediation-webhook-secret-at-least-32-bytes";
process.env.PAYGATE_CLIENT_NAMESPACE = "local";
process.env.PAYGATE_SANDBOX = "true";
process.env.NODE_ENV = "test";

const { default: BetterSqlite } = await import("better-sqlite3");

const db = await import("../src/lib/db.server.ts");
const { query, closeDatabase, withTransaction } = db;
await db.checkDatabase();

const NOW = new Date().toISOString();
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const EVENT_DATE = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

async function seedUser(id, role = "user", email = `${id}@example.com`) {
	await query("INSERT INTO users (id, email, role) VALUES (?, ?, ?)", [id, email, role]);
}

async function seedEvent(id, overrides = {}) {
	const values = {
		id,
		title: `Event ${id}`,
		slug: `event-${id}`,
		date: EVENT_DATE,
		status: "published",
		registration_mode: "internal",
		registration_open: 1,
		max_capacity: 50,
		base_fee_paise: 0,
		check_in_enabled: 0,
		waitlist_enabled: 0,
		...overrides,
	};
	await query(
		`INSERT INTO events (id, title, slug, date, status, registration_mode, registration_open,
		                     max_capacity, base_fee_paise, check_in_enabled, waitlist_enabled,
		                     eligible_semesters, eligible_programmes)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			values.id, values.title, values.slug, values.date, values.status,
			values.registration_mode, values.registration_open, values.max_capacity,
			values.base_fee_paise, values.check_in_enabled, values.waitlist_enabled,
			values.eligible_semesters ?? null, values.eligible_programmes ?? null,
		],
	);
}

try {
	section("FIN-02: waitlist eligibility parses stored arrays");
	{
		const { joinWaitlist } = await import("../src/server/registration/attendee-surfaces.ts");
		const actor = "wl-user-1";
		await seedUser(actor);
		await seedUser("wl-filler");
		await seedEvent("wl-event", {
			max_capacity: 1,
			waitlist_enabled: 1,
			eligible_semesters: JSON.stringify(["S5"]),
		});
		// Fill the only seat.
		await query(
			`INSERT INTO registrations (id, user_id, event_id, registration_status, payment_status, final_fee_paise, base_fee_paise)
			 VALUES ('wl-reg', 'wl-filler', 'wl-event', 'confirmed', 'not_required', 0, 0)`,
		);
		await query("UPDATE events SET registered_count = 1 WHERE id = 'wl-event'");

		const eligible = await joinWaitlist({ id: actor, role: "user" }, "wl-event", { semester: "S5" });
		check(eligible.joined === true, "an eligible S5 attendee can join a restricted waitlist");

		// A second user with the wrong semester gets a controlled refusal.
		await seedUser("wl-user-2");
		await expectThrow(
			() => joinWaitlist({ id: "wl-user-2", role: "user" }, "wl-event", { semester: "S3" }),
			/NOT_ELIGIBLE/,
			"an ineligible semester is refused, not a 500",
		);

		// `[]` means "no restriction" and used to crash the same parser.
		await seedUser("wl-user-3");
		await query("UPDATE events SET eligible_semesters = '[]' WHERE id = 'wl-event'");
		const open = await joinWaitlist({ id: "wl-user-3", role: "user" }, "wl-event", {});
		check(open.joined === true, "an empty eligibility array means open, not a crash");
	}

	section("DB-05: capacity change reconciles the waitlist");
	{
		const { updateCatalogRecord } = await import("../src/server/admin/catalog.ts");
		await seedUser("cap-admin", "admin");
		await seedEvent("cap-event", { max_capacity: 1, waitlist_enabled: 1 });
		await query("UPDATE events SET registered_count = 0 WHERE id = 'cap-event'");
		await query(
			`INSERT INTO event_waitlist (id, event_id, user_id, status, active_key, joined_at)
			 VALUES ('cap-wl', 'cap-event', 'cap-admin', 'waiting', 'cap-event:cap-admin', ?)`,
			[NOW],
		);
		await updateCatalogRecord({ id: "cap-admin", role: "admin" }, "events", "cap-event", { max_capacity: 2 });
		const row = await query("SELECT status FROM event_waitlist WHERE id = 'cap-wl'");
		check(row.rows[0]?.status === "offered", "raising capacity offers the waiting attendee a seat");
	}

	section("DB-02: concurrent demotions cannot remove the last administrator");
	{
		const { changeUserRole } = await import("../src/server/admin/service.ts");
		await seedUser("admin-a", "admin");
		await seedUser("admin-b", "admin");
		// Earlier sections seeded other administrators; this test is about the
		// final seat, so they are demoted first.
		await query("UPDATE users SET role = 'user' WHERE role = 'admin' AND id NOT IN ('admin-a', 'admin-b')");
		const results = await Promise.allSettled([
			changeUserRole({ id: "admin-a", role: "admin" }, "admin-b", "user"),
			changeUserRole({ id: "admin-b", role: "admin" }, "admin-a", "user"),
		]);
		const rejected = results.filter((result) => result.status === "rejected");
		check(rejected.length >= 1, "at least one concurrent demotion is refused");
		const admins = await query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
		check(Number(admins.rows[0]?.n) >= 1, "at least one administrator remains");
	}

	section("DB-04: a counter failure rolls the command back");
	{
		const { runRegistrationCommand } = await import("../src/server/admin/operations.ts");
		await seedUser("ci-user");
		await seedEvent("ci-event", { check_in_enabled: 1 });
		await query(
			`INSERT INTO registrations (id, user_id, event_id, registration_status, payment_status,
			                            final_fee_paise, base_fee_paise, ticket_id)
			 VALUES ('ci-reg', 'ci-user', 'ci-event', 'confirmed', 'not_required', 0, 0, 'TKT-CI')`,
		);
		const raw = new BetterSqlite(dbPath);
		raw.exec(`CREATE TRIGGER block_counter BEFORE UPDATE OF registered_count ON events
		          BEGIN SELECT RAISE(ABORT, 'counter-blocked'); END`);
		await expectThrow(
			() => runRegistrationCommand({ id: "ci-user", role: "admin" }, "ci-reg", { action: "check-in" }),
			/counter-blocked|constraint/i,
			"the command reports the counter failure",
		);
		raw.exec("DROP TRIGGER block_counter");
		raw.close();
		const row = await query("SELECT checked_in FROM registrations WHERE id = 'ci-reg'");
		check(Number(row.rows[0]?.checked_in) === 0, "the check-in rolled back with the counter update");
	}

	section("FIN-06: refund approvals can be corrected and withdrawn");
	{
		const { approveRefund, amendRefundAmount, withdrawRefund, activeRefundId } = await import(
			"../src/server/payments/refunds.ts"
		);
		await seedUser("ref-admin", "admin");
		await query(
			`INSERT INTO payments (id, registration_id, event_id, provider, status, base_fee_paise,
			                       discount_paise, final_fee_paise, collected_paise, refunded_paise,
			                       confirmation_source, captured_at)
			 VALUES ('ref-pay', 'ci-reg', 'ci-event', 'paygate', 'captured', 10000, 0, 10000, 10000, 0,
			         'paygate', ?)`,
			[NOW],
		);
		await approveRefund({ registrationId: "ci-reg", amount: 3000, actorId: "ref-admin", note: "wrong amount", now: NOW });
		const active = await activeRefundId("ref-pay");
		check(Boolean(active), "approval created a queued refund");
		await amendRefundAmount({ registrationId: "ci-reg", expectedRefundId: active, amount: 5000, note: "corrected", now: NOW });
		const corrected = await query("SELECT amount_paise, status FROM payment_refunds WHERE id = ?", [active]);
		check(Number(corrected.rows[0]?.amount_paise) === 5000 && corrected.rows[0]?.status === "queued",
			"a queued approval can be corrected");

		await withdrawRefund({ registrationId: "ci-reg", expectedRefundId: active, note: "mistake", now: NOW });
		const withdrawn = await query("SELECT status FROM payment_refunds WHERE id = ?", [active]);
		check(withdrawn.rows[0]?.status === "cancelled", "withdrawal marks the approval cancelled");
		check((await activeRefundId("ref-pay")) === "", "a cancelled approval is no longer active");

		await approveRefund({ registrationId: "ci-reg", amount: 4000, actorId: "ref-admin", note: "new", now: NOW });
		const submitted = await activeRefundId("ref-pay");
		await query("UPDATE payment_refunds SET status = 'submitted', provider_refund_id = 'UTR1' WHERE id = ?", [submitted]);
		await expectThrow(
			() => withdrawRefund({ registrationId: "ci-reg", expectedRefundId: submitted, note: "cancel", now: NOW }),
			/REFUND_SUBMITTED/,
			"a submitted transfer cannot be withdrawn",
		);
	}

	section("membership: strict decisions and no accidental grant");
	{
		const { setVerifiedMembership, verifiedMembership } = await import("../src/server/registration/membership.ts");
		await seedUser("mem-user");
		await seedUser("mem-admin", "admin");
		const actor = { id: "mem-admin", role: "admin" };
		await expectThrow(
			() => setVerifiedMembership(actor, "mem-user", { revoke: "true", note: "script" }),
			/INVALID_DECISION/,
			"the string 'true' is not a revoke",
		);
		await expectThrow(
			() => setVerifiedMembership(actor, "mem-user", { revoke: true, note: "x", extra: 1 }),
			/UNKNOWN_FIELD/,
			"unknown fields are rejected",
		);
		await setVerifiedMembership(actor, "mem-user", {
			decision: "verify", membershipId: "IEEE-1", validThrough: FUTURE, note: "card checked",
		});
		check((await verifiedMembership("mem-user")) === "IEEE-1", "verification grants a discount");
		await setVerifiedMembership(actor, "mem-user", { decision: "revoke", note: "lapsed" });
		check((await verifiedMembership("mem-user")) === "", "revocation removes it");
	}

	section("SEC-01: filter parser limits");
	{
		const { translateFilter } = await import("../src/server/records/policy.ts");
		const columns = new Set(["title"]);
		await expectThrow(
			() => translateFilter(`title = '${"x".repeat(600)}'`, columns),
			/longer than/,
			"an over-long filter is refused",
		);
		await expectThrow(
			() => translateFilter(`${"(".repeat(20)}title = 'x'${")".repeat(20)}`, columns),
			/deeper than/,
			"deep nesting is refused",
		);
		await expectThrow(
			() => translateFilter(Array.from({ length: 100 }, () => "title = 'x'").join(" && "), columns),
			/more than|longer than/,
			"a flat chain is bounded before SQLite sees it",
		);
	}

	section("FIN-03: a free self-service registration queues its ticket");
	{
		const { createRegistration } = await import("../src/server/registration/create.ts");
		await seedUser("free-user");
		await seedEvent("free-event", { base_fee_paise: 0 });
		const responses = { name: "Free User", email: "free-user@example.com", phone: "9876543210" };
		const first = await createRegistration({
			eventId: "free-event",
			userId: "free-user",
			formResponses: responses,
		});
		check(first.ok && first.registrationStatus === "confirmed" && first.paymentStatus === "not_required",
			"the free registration is confirmed", first);
		const queued = await query("SELECT kind, status FROM notification_outbox WHERE registration_id = ?", [
			first.registrationId,
		]);
		check(queued.rows.length === 1 && queued.rows[0]?.kind === "ticket",
			"exactly one ticket notification was queued in the same command", queued.rows);
		await createRegistration({ eventId: "free-event", userId: "free-user", formResponses: responses });
		const afterReplay = await query("SELECT COUNT(*) AS n FROM notification_outbox WHERE registration_id = ?", [
			first.registrationId,
		]);
		check(Number(afterReplay.rows[0]?.n) === 1, "a replayed registration does not queue a second ticket");
	}

	section("DB-01: removing the last attendance credit clears checked_in");
	{
		const { correctAttendance } = await import("../src/server/attendance/service.ts");
		await seedUser("att-user");
		await seedUser("att-admin", "admin");
		await seedEvent("att-event", { check_in_enabled: 1 });
		await query(
			`INSERT INTO event_sessions (id, event_id, title, starts_at, attendance_enabled, check_in_enabled)
			 VALUES ('att-sess', 'att-event', 'Morning', ?, 1, 1)`,
			[EVENT_DATE],
		);
		await query(
			`INSERT INTO registrations (id, user_id, event_id, registration_status, payment_status,
			                            final_fee_paise, base_fee_paise, ticket_id, checked_in, checked_in_at)
			 VALUES ('att-reg', 'att-user', 'att-event', 'confirmed', 'not_required', 0, 0, 'TKT-ATT', 1, ?)`,
			[NOW],
		);
		await query(
			`INSERT INTO attendance_records (id, event_id, session_id, registration_id, type, occurred_at, source)
			 VALUES ('att-rec', 'att-event', 'att-sess', 'att-reg', 'present', ?, 'scanner')`,
			[NOW],
		);
		await correctAttendance({ id: "att-admin", role: "admin" }, {
			registrationId: "att-reg", sessionId: "att-sess", action: "manual_remove", note: "left early",
		});
		const row = await query("SELECT checked_in, checked_in_at FROM registrations WHERE id = 'att-reg'");
		check(Number(row.rows[0]?.checked_in) === 0 && row.rows[0]?.checked_in_at === null,
			"the legacy checked_in projection is cleared", row.rows[0]);
		const history = await query("SELECT type FROM attendance_records WHERE registration_id = 'att-reg' ORDER BY occurred_at");
		check(history.rows.some((item) => item.type === "manual_remove"), "the correction is appended, not a mutation");
	}

	section("cross-connection: a real second writer is serialised, not corrupted");
	{
		// A second *process* is required: better-sqlite3 is synchronous, so a
		// same-thread timer cannot release a lock while the app's BEGIN IMMEDIATE
		// is blocking that thread.
		const holder = spawn(process.execPath, ["-e", `
			const Database = require("better-sqlite3");
			const db = new Database(process.argv[1]);
			db.pragma("journal_mode = WAL");
			db.pragma("busy_timeout = 5000");
			db.exec("BEGIN IMMEDIATE");
			db.exec("UPDATE events SET title = title WHERE id = 'cap-event'");
			setTimeout(() => { db.exec("COMMIT"); db.close(); process.exit(0); }, 400);
		`, dbPath], { cwd: process.cwd(), stdio: "ignore" });
		const exited = new Promise((resolve) => holder.on("exit", resolve));
		await new Promise((resolve) => setTimeout(resolve, 150));
		const started = Date.now();
		await withTransaction(async () => {
			await query("INSERT INTO admin_audit_log (id, action, outcome) VALUES ('xconn', 'test.cross-connection', 'success')");
		});
		const waited = Date.now() - started;
		await exited;
		const row = await query("SELECT id FROM admin_audit_log WHERE id = 'xconn'");
		check(row.rows.length === 1, "the write waited for the second process and then committed");
		check(waited >= 150, "the app waited for the external lock rather than failing immediately", waited);
	}

	section("DB-07: a current database missing a canonical object is refused, with no write");
	{
		const { verifyBaseline } = await import("../src/lib/db-migrate.server.ts");
		const SCHEMA_SQL = readFileSync(resolve("sqlite/schema.sql"), "utf8");

		const tableDdl = (table) => {
			const ddl = new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`).exec(SCHEMA_SQL)?.[0];
			if (!ddl) throw new Error(`no ${table} DDL in sqlite/schema.sql`);
			return ddl;
		};

		/** A current database, then one deliberate mutation. */
		let seq = 0;
		const currentDatabase = (mutate) => {
			seq += 1;
			const path = join(workDir, `shape-${seq}.db`);
			const raw = new BetterSqlite(path);
			raw.pragma("foreign_keys = ON");
			raw.exec(SCHEMA_SQL);
			raw.pragma("user_version = 4");
			if (mutate) {
				raw.pragma("foreign_keys = OFF");
				mutate(raw);
				raw.pragma("foreign_keys = ON");
			}
			return raw;
		};

		/**
		 * `verifyBaseline` refuses, names the reason, and changes nothing.
		 * `fragment` pins *which* finding fired, so a refusal for the wrong reason
		 * does not count.
		 */
		const refused = (label, mutate, fragment, expected = "DB_SHAPE_INVALID") => {
			const raw = currentDatabase(mutate);
			const before = raw
				.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
				.all();
			let error = null;
			try {
				verifyBaseline(raw, { expectVersion: 4, schemaSql: SCHEMA_SQL });
			} catch (err) {
				error = err;
			}
			const after = raw
				.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
				.all();
			check(error?.code === expected, `${label}: refused as ${expected}`, error?.code);
			if (fragment) {
				check(
					JSON.stringify(error?.detail ?? {}).includes(fragment),
					`${label}: the finding is ${fragment}`,
					error?.detail,
				);
			}
			check(
				JSON.stringify(before) === JSON.stringify(after),
				`${label}: the refused file is structurally unchanged`,
			);
			raw.close();
		};

		// A table inside the old 13-of-27 marker subset.
		refused("missing payment_refunds", (raw) => raw.exec("DROP TABLE payment_refunds"), "missing-table");
		// Two tables the old markers never named. This is the regression the
		// canonical diff exists for: they used to boot.
		refused("missing blogs", (raw) => raw.exec("DROP TABLE blogs"), "missing-table");
		refused("missing community_profiles", (raw) => raw.exec("DROP TABLE community_profiles"), "missing-table");
		// A column no current test inserts into, so the loss is silent at runtime.
		refused("missing column", (raw) => raw.exec("ALTER TABLE blogs DROP COLUMN topic_label"), "missing-column");
		// Partial uniqueness is a capacity invariant, not a cosmetic index.
		refused("missing index", (raw) => raw.exec("DROP INDEX registrations_active_uq"), "missing-index");
		refused(
			"index predicate dropped",
			(raw) => {
				raw.exec("DROP INDEX registrations_active_uq");
				raw.exec("CREATE UNIQUE INDEX registrations_active_uq ON registrations (user_id, event_id)");
			},
			"definition-changed",
		);
		refused(
			"missing append-only trigger",
			(raw) => raw.exec("DROP TRIGGER attendance_records_no_delete"),
			"missing-trigger",
		);
		refused(
			"missing refund-sum trigger",
			(raw) => raw.exec("DROP TRIGGER payment_refunds_sum_bound_insert"),
			"missing-trigger",
		);
		// The money rule itself. A CHECK cannot be dropped in place, so rebuild the
		// (empty) table without it, exactly the shape a bad hand-edit leaves behind.
		refused(
			"dropped refund ceiling",
			(raw) => {
				raw.exec("DROP TRIGGER IF EXISTS payment_refunds_sum_bound_insert; DROP TRIGGER IF EXISTS payment_refunds_sum_bound_update");
				raw.exec("DROP TABLE payments");
				raw.exec(
					tableDdl("payments").replace(/,\n\t-- A payment can never have refunded[\s\S]*?\n\);/, "\n);"),
				);
			},
			"missing-check",
		);
		// Nullability is enforcement: the partial index cannot see a NULL status.
		refused(
			"nullable registration_status",
			(raw) => {
				raw.exec(
					"DROP TRIGGER IF EXISTS payment_refunds_sum_bound_insert; DROP TRIGGER IF EXISTS payment_refunds_sum_bound_update",
				);
				raw.exec("DROP TABLE payments");
				raw.exec("DROP TABLE registrations");
				raw.exec(
					tableDdl("registrations")
						.replace("payment_status      TEXT NOT NULL", "payment_status      TEXT")
						.replace("registration_status TEXT NOT NULL", "registration_status TEXT"),
				);
			},
			"column-changed",
		);
		// A RESTRICT weakened to CASCADE loses rows silently.
		refused(
			"attendance FK weakened to CASCADE",
			(raw) => {
				raw.exec("DROP TRIGGER IF EXISTS attendance_records_no_update; DROP TRIGGER IF EXISTS attendance_records_no_delete");
				raw.exec("DROP TABLE attendance_records");
				raw.exec(
					tableDdl("attendance_records").replace(
						"event_id        TEXT NOT NULL REFERENCES events (id) ON DELETE RESTRICT",
						"event_id        TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE",
					),
				);
			},
			"foreign-key-changed",
		);

		// An equivalent definition must still boot: the check is structural, not
		// textual. Whitespace, quoted identifiers and `!=` are all the same index.
		const equivalent = currentDatabase((raw) => {
			raw.exec("DROP INDEX registrations_active_uq");
			raw.exec(
				`CREATE UNIQUE INDEX registrations_active_uq
				   ON "registrations" ( "user_id" , "event_id" )
				   WHERE "registration_status" IN ('pending','confirmed') AND "user_id" IS NOT NULL`,
			);
		});
		let equivalentError = null;
		try {
			verifyBaseline(equivalent, { expectVersion: 4, schemaSql: SCHEMA_SQL });
		} catch (err) {
			equivalentError = err;
		}
		check(equivalentError === null, "an equivalently written index predicate still boots", equivalentError?.message);
		equivalent.close();

		// An extra object is reported, not a refusal: a rollback image on a newer
		// database must not brick boot.
		const extra = currentDatabase((raw) => raw.exec("CREATE INDEX extra_user_email_idx ON users (email)"));
		const extraResult = verifyBaseline(extra, { expectVersion: 4, schemaSql: SCHEMA_SQL });
		check(
			extraResult.tolerated.some((diff) => diff.object === "index:extra_user_email_idx"),
			"an extra index is tolerated and reported",
			extraResult.tolerated,
		);
		extra.close();
	}
} finally {
	closeDatabase();
	rmSync(workDir, { recursive: true, force: true });
}

console.log(`\n==== ${passed} passed, ${failures.length} failed ====`);
if (failures.length) process.exitCode = 1;
