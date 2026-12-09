import { describe, expect, it } from "vitest";

import {
	ADMIN_CATALOG_SPECS,
	prepareCatalogPayload,
} from "@/server/admin/catalog";
import { sameFieldValue } from "@/server/admin/catalog-policy";

/**
 * The submit paths of the admin editors against the collection write policy.
 *
 * These are synthetic bodies shaped exactly like the client's
 * (`src/features/admin/events/event-form.tsx#buildPayload` and
 * `src/features/admin/societies/society-form.tsx#handleSubmit`), so a policy
 * change that strands a legitimate save fails here instead of in the browser.
 *
 * Nothing below touches SQLite: column sets are spelled out.
 */

/** A column set spelled out, so nothing here has to open the database. */
const columnSet = (...names: string[]): Set<string> => new Set(names);

const EVENT_COLUMNS = columnSet(
	"id",
	"title",
	"slug",
	"description",
	"date",
	"end_date",
	"time_tbc",
	"timezone",
	"venue",
	"location_address",
	"price",
	"base_fee_paise",
	"society_id",
	"banner",
	"status",
	"max_capacity",
	"registration_open",
	"registration_start",
	"registration_deadline",
	"registration_mode",
	"check_in_enabled",
	"contact_email",
	"contact_phone",
	"tags",
	"is_deleted",
	"form_template",
	"registered_count",
	"checked_in_count",
	"collect_ieee_member",
	"external_form_url",
	"external_link",
	"whatsapp_link",
	"attendance_mode",
	"allow_self_cancellation",
	"self_cancellation_until",
	"refund_request_until",
	"refund_policy",
	"waitlist_enabled",
	"waitlist_offer_minutes",
	"waitlist_reserved_count",
	"eligible_semesters",
	"eligible_programmes",
	"ieee_member_discount_percent",
	"requirements",
	"attendee_note",
	"approval_status",
	"updated_at",
);

const SOCIETY_COLUMNS = columnSet(
	"id",
	"name",
	"slug",
	"bio",
	"logo",
	"banner",
	"is_hidden",
	"default_whatsapp_link",
	"created_at",
	"updated_at",
);

/** `buildPayload()` from the event form, verbatim in shape. */
function eventFormPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		title: "Hardware Security",
		description: "",
		venue: "AI Lab",
		timezone: "Asia/Kolkata",
		attendanceMode: "onsite",
		locationAddress: "",
		price: 0,
		baseFeePaise: 0,
		ieeeMemberDiscountPercent: 0,
		status: "draft",
		society: "soc-1",
		registrationMode: "internal",
		registrationOpen: true,
		checkInEnabled: true,
		collectIeeeMember: false,
		eligibleSemesters: [],
		eligibleProgrammes: [],
		requirements: [],
		attendeeNote: "",
		timeTbc: false,
		date: "2026-12-01T09:00",
		endDate: "",
		registrationStart: "",
		registrationDeadline: "",
		allowSelfCancellation: false,
		selfCancellationUntil: "",
		refundRequestUntil: "",
		refundPolicy: "",
		waitlistEnabled: false,
		waitlistOfferMinutes: 360,
		contactEmail: "",
		contactPhone: "",
		externalLink: "",
		tags: "",
		externalFormUrl: "",
		formTemplate: [],
		maxCapacity: 0,
		coupons: [],
		...overrides,
	};
}

const eventSpec = ADMIN_CATALOG_SPECS.events;
const societySpec = ADMIN_CATALOG_SPECS.societies;

describe("event create: the form's `society` reaches `society_id`", () => {
	it("maps the alias onto the canonical column", () => {
		const entries = prepareCatalogPayload(eventSpec, "create", { society: "soc-1", title: "T" }, EVENT_COLUMNS, true);
		expect(Object.fromEntries(entries)).toMatchObject({ society_id: "soc-1", title: "T", status: "draft" });
	});

	it("accepts the canonical column alone", () => {
		const entries = prepareCatalogPayload(eventSpec, "create", { society_id: "soc-1" }, EVENT_COLUMNS, true);
		expect(Object.fromEntries(entries)).toMatchObject({ society_id: "soc-1", status: "draft" });
	});

	it("refuses an alias and its column that disagree", () => {
		expect(() =>
			prepareCatalogPayload(eventSpec, "create", { society: "soc-1", society_id: "soc-2" }, EVENT_COLUMNS, true),
		).toThrow(/society_id/);
	});

	it("treats an alias and its column with the same value as one field", () => {
		const entries = prepareCatalogPayload(
			eventSpec,
			"create",
			{ society: "soc-1", society_id: "soc-1" },
			EVENT_COLUMNS,
			true,
		);
		expect(Object.fromEntries(entries)).toMatchObject({ society_id: "soc-1", status: "draft" });
	});

	it("keeps the host society on a real form create", () => {
		const created = prepareCatalogPayload(eventSpec, "create", eventFormPayload(), EVENT_COLUMNS, true);
		const fields = Object.fromEntries(created);
		expect(fields.society_id).toBe("soc-1");
		expect(fields.status).toBe("draft");
	});

	it("accepts a draft with no society; the route inserts NULL for the FK", () => {
		const payload = eventFormPayload({ society: "" });
		const created = prepareCatalogPayload(eventSpec, "create", payload, EVENT_COLUMNS, true);
		expect(created.some(([key, value]) => key === "society_id" && value === "")).toBe(false);
		expect(created.some(([key]) => key === "society_id")).toBe(false);
	});

	it("never lets the form's `status` publish a new event", () => {
		const payload = eventFormPayload({ status: "published" });
		expect(eventSpec.createFields).not.toContain("status");
		const created = prepareCatalogPayload(eventSpec, "create", payload, EVENT_COLUMNS, true);
		expect(Object.fromEntries(created)).toMatchObject({ status: "draft" });
	});

	it("translates a camelCase form field", () => {
		const entries = prepareCatalogPayload(eventSpec, "update", { endDate: "2026-12-01" }, EVENT_COLUMNS, true);
		expect(Object.fromEntries(entries)).toEqual({ end_date: "2026-12-01" });
	});
});

describe("event edit: the form's own payload is accepted", () => {
	it("maps the full form payload onto allowed columns", () => {
		const writable = prepareCatalogPayload(eventSpec, "update", eventFormPayload(), EVENT_COLUMNS, true);
		const fields = Object.fromEntries(writable);
		expect(fields.title).toBe("Hardware Security");
		expect(fields.venue).toBe("AI Lab");
		expect(fields.form_template).toBe("[]");
		expect(fields).not.toHaveProperty("society_id");
		expect(fields).not.toHaveProperty("status");
	});

	it("does not fail a save that restates only unchanged values", () => {
		const existing = { title: "Hardware Security", registration_open: 1, time_tbc: 0 };
		const writable = prepareCatalogPayload(eventSpec, "update", eventFormPayload(), EVENT_COLUMNS, true);
		const changed = writable.filter(
			([key, value]) => !sameFieldValue(existing[key as keyof typeof existing], value),
		);
		expect(changed.map(([key]) => key)).not.toContain("title");
		expect(changed.length).toBeLessThan(writable.length);
	});

	it("returns empty entries when a body holds only readonly columns", () => {
		const writable = prepareCatalogPayload(
			eventSpec,
			"update",
			{ approval_status: "approved", registered_count: 3 },
			EVENT_COLUMNS,
			true,
		);
		expect(writable).toEqual([]);
	});
});

describe("society editor: hidden/unhide is a full-visibility action", () => {
	const createPayload = { name: "Computer Society", slug: "computer-society", bio: "", defaultWhatsappLink: "" };

	it("creates hidden, then the same save unhides once the profile exists", () => {
		const createEntries = prepareCatalogPayload(societySpec, "create", createPayload, SOCIETY_COLUMNS, true);
		expect(Object.fromEntries(createEntries)).toMatchObject({
			name: "Computer Society",
			is_hidden: 1,
		});

		const unhideEntries = prepareCatalogPayload(
			societySpec,
			"update",
			{ ...createPayload, isHidden: false },
			SOCIETY_COLUMNS,
			true,
		);
		expect(Object.fromEntries(unhideEntries)).toHaveProperty("is_hidden", 0);
	});

	it("does not let a scoped society editor unhide or hide", () => {
		const entries = prepareCatalogPayload(
			societySpec,
			"update",
			{ name: "N", isHidden: false },
			SOCIETY_COLUMNS,
			false,
		);
		expect(Object.fromEntries(entries)).toEqual({ name: "N" });
	});

	it("keeps the profile fields a scoped editor does own", () => {
		const payload = { name: "CS", slug: "cs", bio: "b", defaultWhatsappLink: "https://chat" };
		const entries = prepareCatalogPayload(societySpec, "update", payload, SOCIETY_COLUMNS, false);
		expect(Object.fromEntries(entries)).toEqual({
			name: "CS",
			slug: "cs",
			bio: "b",
			default_whatsapp_link: "https://chat",
		});
	});
});

describe("sameFieldValue matches how SQLite stores the value", () => {
	it("treats booleans as 0/1", () => {
		expect(sameFieldValue(1, true)).toBe(true);
		expect(sameFieldValue(0, false)).toBe(true);
		expect(sameFieldValue(0, true)).toBe(false);
	});

	it("compares strings and numbers strictly", () => {
		expect(sameFieldValue("360", 360)).toBe(false);
		expect(sameFieldValue(null, null)).toBe(true);
	});
});
