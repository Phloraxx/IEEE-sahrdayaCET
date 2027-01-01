/**
 * Public read queries against SQLite.
 *
 * Replaces the legacy `createPublicPB()` calls. Every query here encodes a
 * legacy rule as a WHERE clause — that is the point of the port: the rule
 * that used to live in the collection config now lives next to the query, and
 * there is no second path to the data.
 *
 * Rules translated here:
 *   events      `(status="published" || status="completed") && isDeleted != true`
 *   societies   `isHidden = false`
 *   execom      public by default; contact fields are projected out per query
 *   tickets     a ticket is public only if its registration and event agree
 *
 * These functions return snake_case rows. The callers keep their existing
 * mappers and domain rules (lifecycle, pricing, eligibility) untouched.
 */

import { branchTeams } from "@/lib/branch-teams";
import { query } from "@/lib/db.server";
import { ttlMemo } from "./cache.server";

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Columns the public event surfaces read. */
// Festival passes use /infinia and the guarded registration loader, never
// a generic detail page, cached search result, list or society price card.
const standardEvent = `NOT EXISTS (SELECT 1 FROM festival_editions fe WHERE fe.event_id = e.id)`;
const EVENT_COLUMNS = `
	e.id, e.title, e.slug, e.description, e.date, e.end_date, e.time_tbc,
	e.venue, e.timezone, e.attendance_mode, e.location_address, e.price,
	e.banner, e.status, e.registration_open, e.registration_mode,
	e.registration_start, e.registration_deadline, e.max_capacity,
	e.registered_count, e.waitlist_enabled, e.waitlist_reserved_count,
	e.external_form_url, e.external_link, e.collect_ieee_member,
	e.ieee_member_discount_percent, e.eligible_semesters, e.eligible_programmes,
	e.requirements, e.attendee_note, e.refund_policy, e.allow_self_cancellation, e.tags, e.contact_email, e.contact_phone,
	e.is_deleted, e.check_in_enabled, e.form_template, e.created_at, e.updated_at,
	e.society_id
`;

const SOCIETY_COLUMNS = `
	s.id AS society_row_id, s.name AS society_name,
	s.slug AS society_slug, s.logo AS society_logo
`;

export interface EventRow {
	id: string;
	title: string;
	slug: string;
	description: string | null;
	date: string;
	end_date: string | null;
	time_tbc: number;
	venue: string | null;
	timezone: string | null;
	attendance_mode: string | null;
	location_address: string | null;
	price: number | null;
	banner: string | null;
	status: string | null;
	registration_open: number;
	registration_mode: string | null;
	registration_start: string | null;
	registration_deadline: string | null;
	max_capacity: number | null;
	registered_count: number;
	waitlist_enabled: number;
	waitlist_reserved_count: number;
	external_form_url: string | null;
	external_link: string | null;
	collect_ieee_member: number;
	ieee_member_discount_percent: number;
	eligible_semesters: string | null;
	eligible_programmes: string | null;
	requirements: string | null;
	attendee_note: string | null;
	refund_policy?: string | null;
	allow_self_cancellation?: number;
	tags: string | null;
	contact_email: string | null;
	contact_phone: string | null;
	is_deleted: number;
	check_in_enabled: number;
	form_template: string | null;
	created_at: string;
	updated_at: string;
	society_id: string | null;
	society_row_id: string | null;
	society_name: string | null;
	society_slug: string | null;
	society_logo: string | null;
}

// Keep form fields, contact details and audience rules on detail reads only.
const listingFields = [
	"id", "title", "slug", "description", "date", "end_date", "time_tbc", "venue",
	"price", "banner", "status", "registration_open", "registration_mode",
	"registration_start", "registration_deadline", "max_capacity", "registered_count",
	"waitlist_reserved_count", "external_form_url", "created_at", "updated_at",
] as const satisfies readonly (keyof EventRow)[];
export type ListingRow = Pick<EventRow, typeof listingFields[number] | "society_row_id" | "society_name" | "society_slug">;
const listingColumns = `${listingFields.map((field) => `e.${field}`).join(", ")},
	s.id AS society_row_id, s.name AS society_name, s.slug AS society_slug`;

const fmt = "%Y-%m-%dT%H:%M:%fZ";
const effectiveEnd = `CASE
	WHEN strftime('${fmt}', e.end_date) IS NOT NULL THEN strftime('${fmt}', e.end_date)
	WHEN strftime('${fmt}', e.date) IS NULL THEN NULL
	WHEN e.time_tbc = 1 THEN strftime('${fmt}', e.date, '+330 minutes', 'start of day', '-330 minutes', '+1 day')
	ELSE strftime('${fmt}', e.date)
END`;

export const listPublicEvents = ttlMemo(async function listPublicEvents(): Promise<ListingRow[]> {
	const result = await query<ListingRow>(
		`SELECT ${listingColumns}
		   FROM events e
		   LEFT JOIN societies s ON s.id = e.society_id
		  WHERE ${standardEvent} AND e.is_deleted = 0 AND e.status IN ('published', 'completed')
		  ORDER BY e.date ASC`,
	);
	return result.rows;
});

/**
 * Count of past publicly-displayable events — the home archive figure.
 *
 * Replaces a whole-table `listPublicEvents()` read + JS filter per home
 * render. The WHERE mirrors, in SQL: the public visibility rule, past-ness
 * (`isPastEvent`: `completed`, or the effective end — explicit `end_date`,
 * else the event date, else its Asia/Kolkata day-end for time-TBC events —
 * at or before now), and `isPublicDisplayEvent` (`src/lib/public-event-filter.ts`:
 * test/placeholder titles & slugs, slug `-test` tokens on content-free rows,
 * and content-free rows with a 1–2 char venue or an off-hours ₹1–₹2 price).
 * Title/slug prefix checks are generated per placeholder stem so the SQL
 * stays a single cached statement. Equivalence with the JS filters is
 * covered by `tests/unit/server/perf-db.test.ts`.
 */
const PAST_COUNT_SQL = (() => {
	const trimChars = "char(9, 10, 11, 12, 13, 32)";
	// `^(stem)([-_\\s\\d].*)?$` per stem, for title and slug (lower-cased, trimmed).
	const stems = ["test", "tests", "testss", "testing", "tess", "dummy", "sample", "asdf", "qwerty", "placeholder"];
	const prefixChecks = stems
		.flatMap((stem) => {
			const sep = `(substr(t, ${stem.length + 1}, 1) IN ('-', '_', ' ', char(9), char(10), char(13)) OR substr(t, ${stem.length + 1}, 1) BETWEEN '0' AND '9')`;
			const sepSlug = sep.replaceAll("substr(t,", "substr(s,");
			return [
				`(t = '${stem}' OR s = '${stem}' OR (substr(t, 1, ${stem.length}) = '${stem}' AND ${sep}) OR (substr(s, 1, ${stem.length}) = '${stem}' AND ${sepSlug}))`,
			];
		})
		.join("\n\t\t\t\t\tOR ");
	// `(-test…(-\\d+)?)$` slug token on a content-free row.
	const tokenChecks = ["test", "tests", "testss", "testing"]
		.flatMap((stem) => [
			`s GLOB '*-${stem}'`,
			`(instr(s, '-${stem}-') > 0 AND length(substr(s, instr(s, '-${stem}-') + ${stem.length + 2})) > 0 AND trim(substr(s, instr(s, '-${stem}-') + ${stem.length + 2}), '0123456789') = '')`,
		])
		.join("\n\t\t\t\t\t\tOR ");
	return `
		SELECT count(*) AS n FROM (
			SELECT
				lower(trim(e.title, ${trimChars})) AS t,
				lower(trim(e.slug, ${trimChars})) AS s,
				length(trim(coalesce(e.description, ''), ${trimChars})) > 0 AS has_desc,
				length(trim(coalesce(e.banner, ''), ${trimChars})) > 0 AS has_banner,
				length(trim(coalesce(e.venue, ''), ${trimChars})) AS venue_len,
				cast(strftime('%H', e.date, '+330 minutes') AS integer) AS ist_hour,
				coalesce(e.price, 0) AS price_num,
				e.time_tbc AS time_tbc
			FROM events e
			WHERE e.is_deleted = 0
			  AND e.status IN ('published', 'completed')
			  AND (e.status = 'completed' OR (${effectiveEnd}) <= strftime('${fmt}', ?))
		) WHERE NOT (
				${prefixChecks}
				OR (( ${tokenChecks} ) AND NOT has_desc AND NOT has_banner)
				OR (NOT has_desc AND NOT has_banner AND (
					venue_len BETWEEN 1 AND 2
					OR (coalesce(time_tbc, 0) <> 1 AND ist_hour IS NOT NULL AND ist_hour < 6 AND price_num > 0 AND price_num <= 2)
				))
			)`;
})();

/** Past public-display event count, memoised like the other home readers. */
export const countPastPublicEvents = ttlMemo(async function countPastPublicEvents(
	nowIso?: string,
): Promise<number> {
	const result = await query<{ n: number }>(PAST_COUNT_SQL, [nowIso ?? new Date().toISOString()]);
	return result.rows[0]?.n ?? 0;
});

/** One public event by slug, or undefined. */
export async function getPublicEventBySlug(slug: string): Promise<EventRow | undefined> {
	const result = await query<EventRow>(
		`SELECT ${EVENT_COLUMNS}, ${SOCIETY_COLUMNS}
		   FROM events e
		   LEFT JOIN societies s ON s.id = e.society_id AND s.is_hidden = 0
		  WHERE ${standardEvent} AND e.slug = ? AND e.is_deleted = 0 AND e.status IN ('published', 'completed')
		  LIMIT 1`,
		[slug],
	);
	return result.rows[0];
}

/** One event by id, regardless of status — the caller applies the visibility rule. */
export async function getEventById(id: string): Promise<EventRow | undefined> {
	const result = await query<EventRow>(
		`SELECT ${EVENT_COLUMNS}, ${SOCIETY_COLUMNS}
		   FROM events e
		   LEFT JOIN societies s ON s.id = e.society_id
		  WHERE e.id = ?
		  LIMIT 1`,
		[id],
	);
	return result.rows[0];
}

/** Published events for one society, newest first. */
export async function listPublicEventsForSociety(societyId: string): Promise<EventRow[]> {
	const result = await query<EventRow>(
		`SELECT ${EVENT_COLUMNS}, ${SOCIETY_COLUMNS}
		   FROM events e
		   LEFT JOIN societies s ON s.id = e.society_id
		  WHERE e.society_id = ? AND ${standardEvent}
		    AND e.is_deleted = 0
		    AND e.status IN ('published', 'completed')
		  ORDER BY e.date DESC`,
		[societyId],
	);
	return result.rows;
}

// Apply the same lifecycle boundary as the archive count before fetching rows.
// The home page needs an exact count, so only limit the final rendered cards.
export const listUpcomingEvents = ttlMemo(async function listUpcomingEvents(nowIso?: string) {
	const result = await query<ListingRow>(
		`SELECT ${listingColumns}
		   FROM events e
		   LEFT JOIN societies s ON s.id = e.society_id
		  WHERE ${standardEvent} AND e.is_deleted = 0 AND e.status = 'published'
		    AND coalesce((${effectiveEnd}) > strftime('${fmt}', ?), 1)
		  ORDER BY e.date ASC, e.id`,
		[nowIso ?? new Date().toISOString()],
	);
	return result.rows;
});

// ---------------------------------------------------------------------------
// Societies
// ---------------------------------------------------------------------------

export interface SocietyRow {
	id: string;
	name: string;
	slug: string;
	bio: string | null;
	logo: string | null;
	banner: string | null;
	default_whatsapp_link: string | null;
	created_at: string;
	updated_at: string;
}

/** Visible societies, memoised. No arguments, so a single cache entry. */
export const listPublicSocieties = ttlMemo(async function listPublicSocieties(): Promise<
	SocietyRow[]
> {
	const result = await query<SocietyRow>(
		`SELECT id, name, slug, bio, logo, banner, default_whatsapp_link, created_at, updated_at
		   FROM societies
		  WHERE is_hidden = 0
		  ORDER BY name ASC`,
	);
	return result.rows;
});

export async function getPublicSocietyBySlug(slug: string): Promise<SocietyRow | undefined> {
	const result = await query<SocietyRow>(
		`SELECT id, name, slug, bio, logo, banner, default_whatsapp_link, created_at, updated_at
		   FROM societies
		  WHERE lower(slug) = lower(?) AND is_hidden = 0
		  LIMIT 1`,
		[slug],
	);
	return result.rows[0];
}

/** Chair user ids for a society (the legacy `chair` ownership check). */
export async function listSocietyChairIds(societyId: string): Promise<string[]> {
	const result = await query<{ user_id: string }>(
		"SELECT user_id FROM society_chairs WHERE society_id = ? ORDER BY sort_order",
		[societyId],
	);
	return result.rows.map((row) => row.user_id);
}

// ---------------------------------------------------------------------------
// Execom
// ---------------------------------------------------------------------------

export interface ExecomRow {
	society_id?: string | null;
	id: string;
	name: string;
	position: string;
	department: string | null;
	batch: string | null;
	section: string | null;
	section_id: string | null;
	photo: string | null;
	linkedin: string | null;
	instagram: string | null;
	portfolio: string | null;
	email: string | null;
	phone: string | null;
	sort_order: number | null;
}

/**
 * The public directory.
 *
 * Contact details are deliberately excluded: the legacy hook
 * (`execom.pb.js`) strips them from public responses, and doing it in the SELECT
 * is stronger than doing it in a hook.
 */
/** The whole execom list, memoised. Read by the home page. */
export const listExecom = ttlMemo(async function listExecom(): Promise<ExecomRow[]> {
	const result = await query<ExecomRow>(
		`SELECT id, society_id, name, position, department, batch, section, section_id,
		        photo, linkedin, instagram, portfolio, sort_order
		   FROM execom
		  ORDER BY sort_order ASC, name ASC`,
	);
	return result.rows;
});

/** Batch the visible society profiles. Unassigned core members have no public contact profile. */
export async function listSocietyTeams() {
	const result = await query<Pick<ExecomRow, "id" | "society_id" | "section_id" | "name" | "position" | "photo" | "linkedin" | "instagram" | "portfolio" | "sort_order" | "batch" | "department" | "email" | "phone"> & { slug:string|null; society_name:string|null }>(
		`SELECT e.id, e.society_id, e.section_id, e.name, e.position, e.photo, e.linkedin, e.instagram, e.portfolio,
		        s.slug, s.name AS society_name, e.sort_order, e.batch, e.department,
		        CASE WHEN s.id IS NOT NULL THEN e.email END AS email,
		        CASE WHEN s.id IS NOT NULL THEN e.phone END AS phone
		   FROM execom e LEFT JOIN societies s ON s.id = e.society_id AND s.is_hidden = 0
		  WHERE s.id IS NOT NULL OR (e.society_id IS NULL AND lower(trim(e.section_id)) IN (${Array.from(branchTeams, () => "?").join(",")} ))
		  ORDER BY e.sort_order, e.name`,
        [...branchTeams.keys()],
	);
	return result.rows;
}

/** Directory members for one society, including contact details (society page). */
export async function listExecomForSociety(societyId: string): Promise<ExecomRow[]> {
	const result = await query<ExecomRow>(
		`SELECT id, name, position, department, batch, section, section_id,
		        photo, linkedin, instagram, portfolio, email, phone, sort_order
		   FROM execom
		  WHERE society_id = ?
		  ORDER BY sort_order ASC, name ASC`,
		[societyId],
	);
	return result.rows;
}

/** Execom headcount, memoised. A `count(*)` per home render is pure waste. */
export const countExecom = ttlMemo(async function countExecom(): Promise<number> {
	const result = await query<{ n: number }>("SELECT count(*) AS n FROM execom");
	return result.rows[0]?.n ?? 0;
});

// ---------------------------------------------------------------------------
// Tickets (public QR lookup)
// ---------------------------------------------------------------------------

export interface TicketLookupRow {
	registration_id: string;
	registration_status: string | null;
	event_id: string;
	event_status: string | null;
	event_date: string;
	event_end_date: string | null;
	event_time_tbc: number;
	event_check_in_enabled: number;
	event_is_deleted: number;
}

/**
 * Look up a ticket for the public QR endpoint.
 *
 * Mirrors `GET /api/tickets/lookup`: the ticket id is the registration's
 * `ticket_id`, and the caller applies `getTicketCheckInState` to decide whether
 * the QR may be rendered at all.
 */
export async function lookupTicket(ticketId: string): Promise<TicketLookupRow | undefined> {
	const result = await query<TicketLookupRow>(
		`SELECT r.id AS registration_id, r.registration_status,
		        e.id AS event_id, e.status AS event_status, e.date AS event_date,
		        e.end_date AS event_end_date, e.time_tbc AS event_time_tbc,
		        e.check_in_enabled AS event_check_in_enabled, e.is_deleted AS event_is_deleted
		   FROM registrations r
		   JOIN events e ON e.id = r.event_id
		  WHERE r.ticket_id = ?
		  LIMIT 1`,
		[ticketId],
	);
	return result.rows[0];
}
