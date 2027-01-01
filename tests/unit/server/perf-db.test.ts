import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDatabase, query } from "@/lib/db.server";
import { isPastEvent } from "@/lib/event-lifecycle";
import { isPublicDisplayEvent } from "@/lib/public-event-filter";
import { countPastPublicEvents, listPublicEvents, listUpcomingEvents } from "@/server/public/repo.server";
import { listMyEvents } from "@/server/registration/status";
import { getWaitlistState } from "@/server/registration/attendee-surfaces";

const NOW = "2026-06-15T12:00:00.000Z";

describe("perf: SQL past-count and batched waitlist (DB-backed)", () => {
	let rootDir = "";
	let prevEnv: Record<string, string | undefined> = {};

	async function insertEvent(row: {
		id: string;
		title: string;
		slug: string;
		date: string;
		status?: string;
		end_date?: string | null;
		time_tbc?: number;
		description?: string | null;
		venue?: string | null;
		price?: number | null;
		banner?: string | null;
		is_deleted?: number;
	}) {
		await query(
			`INSERT INTO events (id, title, slug, date, end_date, time_tbc, description, venue, price, banner, status, is_deleted)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			[
				row.id,
				row.title,
				row.slug,
				row.date,
				row.end_date ?? null,
				row.time_tbc ?? 0,
				row.description ?? null,
				row.venue ?? null,
				row.price ?? null,
				row.banner ?? null,
				row.status ?? "published",
				row.is_deleted ?? 0,
			],
		);
	}

	beforeAll(async () => {
		rootDir = mkdtempSync(join(tmpdir(), "ieee-perf-"));
		prevEnv = {
			SQLITE_PATH: process.env.SQLITE_PATH,
			UPLOADS_DIR: process.env.UPLOADS_DIR,
			DEPLOY_ENV: process.env.DEPLOY_ENV,
			APP_SECRET: process.env.APP_SECRET,
			GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
			GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
		};
		await closeDatabase();
		process.env.SQLITE_PATH = join(rootDir, "portal.db");
		process.env.UPLOADS_DIR = join(rootDir, "uploads");
		process.env.DEPLOY_ENV = "staging";
		process.env.APP_SECRET = "test-secret-that-is-at-least-32-bytes-long";
		process.env.GOOGLE_CLIENT_ID = "test";
		process.env.GOOGLE_CLIENT_SECRET = "test";
		mkdirSync(join(rootDir, "uploads"), { recursive: true });

		// --- past-count fixtures (now = 2026-06-15T12:00Z) ---
		for (let i = 0; i < 101; i++) {
			await insertEvent({ id: `archive-${i}`, slug: `archive-${i}`, title: "Archive", date: "2020-01-01T12:00:00Z" });
		}
		// Included:
		await insertEvent({ id: "ev-completed", title: "Done Fest", slug: "done-fest", date: "2027-01-01T00:00:00.000Z", status: "completed", description: "x", banner: "b.webp" });
		await insertEvent({ id: "ev-past", title: "Spring Workshop", slug: "spring-ws", date: "2026-06-01T10:00:00.000Z", description: "x" });
		await insertEvent({ id: "ev-past-tbc", title: "TBC Meetup", slug: "tbc-meetup", date: "2026-06-13T10:00:00.000Z", time_tbc: 1, description: "x" });
		await insertEvent({ id: "ev-endpast", title: "Long Event", slug: "long-ev", date: "2026-06-01T10:00:00.000Z", end_date: "2026-06-02T10:00:00.000Z", description: "x" });
		// Excluded: not past
		await insertEvent({ id: "ev-future", title: "Future Gala", slug: "future-gala", date: "2027-01-01T10:00:00.000Z", description: "x" });
		await insertEvent({ id: "ev-endfuture", title: "Ongoing Conf", slug: "ongoing-conf", date: "2026-06-01T10:00:00.000Z", end_date: "2026-06-20T10:00:00.000Z", description: "x" });
		// time_tbc: same IST day as `now` (starts 01:30 IST Jun 15) — not past until IST day end.
		await insertEvent({ id: "ev-tbc-today", title: "Today TBC", slug: "today-tbc", date: "2026-06-14T20:00:00.000Z", time_tbc: 1, description: "x" });
		// Excluded: visibility
		await insertEvent({ id: "ev-draft", title: "Draft Past", slug: "draft-past", date: "2026-01-01T10:00:00.000Z", status: "draft", description: "x" });
		await insertEvent({ id: "ev-deleted", title: "Deleted Past", slug: "deleted-past", date: "2026-01-01T10:00:00.000Z", description: "x", is_deleted: 1 });
		// Excluded: public-display (test/placeholder) filter
		await insertEvent({ id: "ev-test-title", title: "test event", slug: "real-slug-1", date: "2026-01-01T10:00:00.000Z", description: "x", banner: "b.webp" });
		await insertEvent({ id: "ev-test-slug-token", title: "Launch Day", slug: "launch-test", date: "2026-01-01T10:00:00.000Z" });
		await insertEvent({ id: "ev-placeholder-venue", title: "Mystery", slug: "mystery-ev", date: "2026-01-01T10:00:00.000Z", venue: "ss" });
		// Off-hours IST (01:00 IST Jun 11 = Jun 10 19:30Z), ₹1, no copy/artwork:
		await insertEvent({ id: "ev-offhours", title: "Night Stub", slug: "night-stub", date: "2026-06-10T19:30:00.000Z", price: 1 });

		// --- waitlist fixtures ---
		for (const [id, email] of [["u-main", "main@test.id"], ["u-a", "a@test.id"], ["u-b", "b@test.id"]] as const) {
			await query("INSERT INTO users (id, email, email_verified, name, role) VALUES (?, ?, 1, ?, 'user')", [id, email, id]);
		}
		await insertEvent({ id: "ev-wait", title: "Waiting Event", slug: "waiting-event", date: "2027-01-01T10:00:00.000Z", description: "x" });
		await insertEvent({ id: "ev-offer", title: "Offer Event", slug: "offer-event", date: "2027-01-01T10:00:00.000Z", description: "x" });
		const waits: Array<[string, string, string, string]> = [
			["w-1", "ev-wait", "u-a", "2026-06-01T00:00:00.000Z"],
			["w-2", "ev-wait", "u-b", "2026-06-02T00:00:00.000Z"],
			["w-3", "ev-wait", "u-main", "2026-06-03T00:00:00.000Z"],
		];
		for (const [id, eventId, userId, joined] of waits) {
			await query(
				"INSERT INTO event_waitlist (id, event_id, user_id, status, joined_at) VALUES (?, ?, ?, 'waiting', ?)",
				[id, eventId, userId, joined],
			);
		}
		await query(
			"INSERT INTO event_waitlist (id, event_id, user_id, status, joined_at, offer_expires_at) VALUES ('w-9', 'ev-offer', 'u-main', 'offered', '2026-06-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z')",
		);
		// Tie on joined_at: position falls back to id ASC (inserted in reverse).
		await insertEvent({ id: "ev-wait-tie", title: "Tie Event", slug: "tie-event", date: "2027-01-01T10:00:00.000Z", description: "x" });
		for (const [id, userId] of [["tb-2", "u-b"], ["tb-1", "u-a"]] as const) {
			await query(
				"INSERT INTO event_waitlist (id, event_id, user_id, status, joined_at) VALUES (?, 'ev-wait-tie', ?, 'waiting', '2026-06-05T00:00:00.000Z')",
				[id, userId],
			);
		}
	});

	afterAll(async () => {
		await closeDatabase();
		for (const [key, value] of Object.entries(prevEnv)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(rootDir, { recursive: true, force: true });
	});

	it("finds upcoming and ongoing events beyond 100 published archive rows", async () => {
		const rows = await listUpcomingEvents(NOW);
		expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining(["ev-future", "ev-endfuture", "ev-tbc-today"]));
		expect(rows.some((row) => row.id.startsWith("archive-"))).toBe(false);
		expect(rows[0]).not.toHaveProperty("form_template");
	});

	it("SQL past-count matches the JS filter over listPublicEvents", async () => {
		const rows = await listPublicEvents();
		const now = Date.parse(NOW);
		const expected = rows.filter(
			(row) =>
				isPublicDisplayEvent({
					title: row.title,
					slug: row.slug,
					description: row.description,
					venue: row.venue,
					date: row.date,
					timeTbc: row.time_tbc === 1,
					price: Number(row.price) || 0,
					banner: row.banner,
				}) &&
				isPastEvent({ status: row.status, date: row.date, endDate: row.end_date, timeTbc: row.time_tbc === 1 }, now),
		).length;
		expect(expected).toBe(101 + 4);
		await expect(countPastPublicEvents(NOW)).resolves.toBe(expected);
	});

	it("waitlist positions are batched and correct, incl. events with no registration", async () => {
		const mine = await listMyEvents("u-main");
		const waiting = mine.waitlist.find((row) => row.event.id === "ev-wait");
		const offered = mine.waitlist.find((row) => row.event.id === "ev-offer");
		expect(waiting?.event.title).toBe("Waiting Event");
		expect(waiting?.entry).toMatchObject({ id: "w-3", status: "waiting", position: 3 });
		expect(offered?.entry).toMatchObject({ id: "w-9", status: "offered", position: 0 });
	});

	it("attendee waitlist state matches the same position rule, incl. joined_at ties", async ({ onTestFinished }) => {
		const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(NOW));
		onTestFinished(() => { clock.mockRestore(); });
		const actor = (id: string) => ({ id, role: "user" });
		const main = await getWaitlistState(actor("u-main"), "ev-wait");
		expect(main.state).toMatchObject({ id: "w-3", status: "waiting", position: 3 });
		const offered = await getWaitlistState(actor("u-main"), "ev-offer");
		expect(offered.state).toMatchObject({ id: "w-9", status: "offered", position: 0 });
		// Same joined_at: tb-1 (u-a) sorts before tb-2 (u-b) by id ASC.
		const tieB = await getWaitlistState(actor("u-b"), "ev-wait-tie");
		expect(tieB.state).toMatchObject({ id: "tb-2", status: "waiting", position: 2 });
		const tieA = await getWaitlistState(actor("u-a"), "ev-wait-tie");
		expect(tieA.state).toMatchObject({ id: "tb-1", status: "waiting", position: 1 });
	});
});
