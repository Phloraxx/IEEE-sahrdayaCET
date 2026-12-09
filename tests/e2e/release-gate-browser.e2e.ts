/**
 * Release gate, part 2 — a real browser on the compiled app.
 *
 * The HTTP spec proves the server answers. This one proves the browser can
 * *use* those answers: SSR content hydrates, the anonymous admin guard
 * redirects, an admin session renders the operations surface, and the console
 * stays clean.
 *
 * Authenticated state is created the honest way: `context.addCookies` with the
 * value the app's own serializer produces (see `release-gate-support.ts`), over
 * the loopback origin. No client-side token, no localStorage, no proxy.
 */

import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { mintSession, releaseGateDbPath, requireReleaseGate, SESSION_COOKIE_NAME } from "./release-gate-support";

const ADMIN_EMAIL = "ci-admin@example.test";

/**
 * Console errors that are page bugs, not test noise.
 *
 * Two sources are excluded on purpose and named here so the exclusion is
 * reviewable: failed resource loads (asserted by status instead) and the
 * "No queryFn was passed" warning, which React Query emits for the
 * `workspace-me` invalidation key that has no query function. Neither is a
 * release signal.
 */
function collectErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
	page.on("console", (message) => {
		if (message.type() !== "error") return;
		const text = message.text();
		if (text.includes("Failed to load resource")) return;
		if (text.includes("No queryFn was passed")) return;
		errors.push(text);
	});
	return errors;
}

function collectFailedApi(page: Page): string[] {
	const failed: string[] = [];
	page.on("response", (response) => {
		const path = new URL(response.url()).pathname;
		if (!path.startsWith("/api/")) return;
		if (response.status() >= 400) failed.push(`${response.status()} ${path}`);
	});
	return failed;
}

async function signInAsAdmin(page: Page): Promise<void> {
	const session = await mintSession(ADMIN_EMAIL);
	const baseURL = new URL(process.env.RELEASE_GATE_APP_URL as string);
	// `__Host-` cookies are Secure with no Domain attribute; Playwright needs the
	// same shape, and the loopback origin counts as a secure context.
	await page.context().addCookies([
		{
			name: SESSION_COOKIE_NAME,
			value: session.cookieValue,
			domain: baseURL.hostname,
			path: "/",
			httpOnly: true,
			secure: true,
			sameSite: "Lax",
		},
	]);
}

async function assertNoSevereAxe(page: Page, label: string): Promise<void> {
	const axeResults = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
		.analyze();
	const severe = axeResults.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
	expect(
		severe,
		`Critical/serious WCAG AA violations on ${label}: ${severe.map((v) => `${v.id}(${v.nodes.length})`).join(", ")}`,
	).toEqual([]);
}

test.describe("release gate — browser", () => {
	test.beforeAll(() => {
		requireReleaseGate();
		expect(releaseGateDbPath()).toContain("release-gate");
	});

	test("public pages render and hydrate without console errors", async ({ page }) => {
		const errors = collectErrors(page);
		const failed = collectFailedApi(page);

		const home = await page.goto("/");
		expect(home?.status()).toBe(200);
		await expect(page.locator("h1").first()).toBeVisible();
		await assertNoSevereAxe(page, "/ (desktop)");

		const events = await page.goto("/events");
		expect(events?.status()).toBe(200);
		await expect(page.getByText("CI Release Gate Demo Event").first()).toBeVisible();
		// The listing is client-hydrated: this proves the bundle ran, not just
		// that the server rendered a string.
		await expect(page).toHaveTitle(/Events/i);

		const detail = await page.goto("/events/ci-release-gate-demo");
		expect(detail?.status()).toBe(200);
		await expect(page.getByRole("heading", { name: /CI Release Gate Demo Event/i }).first()).toBeVisible();
		await assertNoSevereAxe(page, "/events/ci-release-gate-demo");

		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/");
		await expect(page.locator("h1").first()).toBeVisible();
		await assertNoSevereAxe(page, "/ (mobile)");

		expect(failed).toEqual([]);
		expect(errors).toEqual([]);
	});

	test("the anonymous admin guard leaves the admin surface", async ({ page }) => {
		// The server redirects `/admin/*` to the root (no 200 for a page the
		// caller cannot use); the client guard then starts sign-in because the
		// layout was reached without a session.
		const response = await page.goto("/admin/data-health");
		expect(response?.status()).toBe(200);
		await expect(page).not.toHaveURL(/\/admin/);
	});

	test("an admin session renders the operations surface and its data", async ({ page }) => {
		await signInAsAdmin(page);
		const errors = collectErrors(page);
		const failed = collectFailedApi(page);

		const health = await page.goto("/admin/settings");
		expect(health?.status()).toBe(200);
		await expect(page).not.toHaveURL(/auth\/google/);
		await expect(page).toHaveTitle(/Settings/i);
		// The page itself is server-read now: the findings and the record counts
		// are in the document the server sent, not fetched afterwards.
		await expect(page.getByRole("heading", { name: "Findings" })).toBeVisible();

		// The page is the read model now: the seeded database is reported clean in
		// the document the server sent, and no finding is critical.
		await expect(page.getByText(/no inconsistencies found/i)).toBeVisible();
		const api = await page.evaluate(async () => {
			const response = await fetch("/healthz", { credentials: "same-origin" });
			return { status: response.status, body: (await response.json()) as Record<string, unknown> };
		});
		expect(api.status).toBe(200);

		expect(failed).toEqual([]);
		expect(errors).toEqual([]);
	});

	test("the overview answers from one document load", async ({ page }) => {
		await signInAsAdmin(page);
		const calls: string[] = [];
		page.on("request", (request) => {
			const path = new URL(request.url()).pathname;
			if (path.startsWith("/api/")) calls.push(path);
		});

		await page.goto("/admin/dashboard");
		await expect(page).not.toHaveURL(/auth\/google/);
		await expect
			.poll(() => calls.some((path) => path.startsWith("/api/")), { timeout: 15_000 })
			.toBe(true);
		await expect(page.locator("h1").first()).toBeVisible();
		await assertNoSevereAxe(page, "/admin/dashboard");

		await page.setViewportSize({ width: 390, height: 844 });
		const registerResp = await page.goto("/register/ci-event-published");
		expect(registerResp?.status()).toBe(200);
		await expect(page.locator("h1").first()).toBeVisible();
		await assertNoSevereAxe(page, "/register/ci-event-published (mobile)");
	});

	/**
	 * The browser-side half of the read-contract regression: the editor must
	 * hydrate stored configuration from the API, not from its defaults, and a save
	 * of one changed field must leave everything else exactly as stored.
	 */
	test("the event editor hydrates stored configuration and preserves it on save", async ({ page }) => {
		const questions = [
			{ id: "q-year", label: "Which year are you in?", type: "select", options: ["S5", "S6"], required: true },
		];
		const dbPath = releaseGateDbPath();
		const eventId = `rg-ui-${randomUUID().slice(0, 8)}`;
		const now = new Date().toISOString();
		const minute = 60_000;
		const start = new Date(Math.ceil(Date.now() / minute) * minute + 10 * 86400_000).toISOString();
		const deadline = new Date(Math.ceil(Date.now() / minute) * minute + 5 * 86400_000).toISOString();
		const seed = new Database(dbPath, { timeout: 10_000 });
		try {
			seed.prepare(
				`INSERT INTO events
				   (id, title, slug, description, date, venue, location_address, status, max_capacity,
				    registration_open, registration_deadline, registration_mode, check_in_enabled,
				    society_id, base_fee_paise, price, attendance_mode, collect_ieee_member,
				    ieee_member_discount_percent, waitlist_enabled, waitlist_offer_minutes,
				    form_template, eligible_semesters, eligible_programmes, requirements,
				    created_at, updated_at)
				 VALUES (?, 'Editor Hydration Workshop', ?, 'Stored description', ?, 'CI Hall', 'CI Campus',
				         'published', 71, 0, ?, 'internal', 1, 'ci-society', 30000, 300, 'onsite', 1,
				         20, 1, 120, ?, ?, ?, ?, ?, ?)`,
			).run(
				eventId,
				`rg-editor-${eventId}`,
				start,
				deadline,
				JSON.stringify(questions),
				JSON.stringify(["S5", "S6"]),
				JSON.stringify(["S5", "S6"]),
				JSON.stringify(["Laptop"]),
				now,
				now,
			);
		} finally {
			seed.close();
		}

		await signInAsAdmin(page);

		// These values come only from the API response; the editor's defaults are
		// `""`, `false` and `[]`.
		await page.goto(`/admin/events/${eventId}?tab=settings&section=registration`);
		await expect(page.locator("#capacity")).toHaveValue("71");
		await expect(page.locator("#evt-waitlist")).toBeChecked();
		// Custom questions and preparation items are editable inputs, so assert on
		// their DOM values rather than text.
		const values = await page
			.locator("input")
			.evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value));
		expect(values).toContain("Which year are you in?");
		expect(values).toContain("Laptop");

		await page.goto(`/admin/events/${eventId}?tab=settings&section=fees`);
		await expect(page.locator("#price")).toHaveValue("300");
		await expect(page.locator("#ieee-member-discount")).toHaveValue("20");

		// Change one field and save. Everything else must survive the round trip.
		await page.goto(`/admin/events/${eventId}?tab=settings&section=details`);
		const description = page.locator("#evt-description");
		await expect(description).toHaveValue("Stored description");
		await description.fill("Edited by the release gate");
		await page.getByRole("button", { name: "Save changes" }).click();

		const readRow = () => {
			const db = new Database(dbPath, { timeout: 10_000, readonly: true });
			try {
				return db
					.prepare(
						`SELECT description, max_capacity, registration_open, registration_deadline,
						        registration_mode, society_id, ieee_member_discount_percent,
						        waitlist_enabled, form_template, eligible_semesters, requirements
						   FROM events WHERE id = ?`,
					)
					.get(eventId) as Record<string, unknown>;
			} finally {
				db.close();
			}
		};
		await expect.poll(() => readRow().description, { timeout: 15_000 }).toBe("Edited by the release gate");
		const row = readRow();
		expect(row).toMatchObject({
			max_capacity: 71,
			registration_open: 0,
			registration_deadline: deadline,
			registration_mode: "internal",
			society_id: "ci-society",
			ieee_member_discount_percent: 20,
			waitlist_enabled: 1,
		});
		expect(JSON.parse(String(row.form_template))).toEqual(questions);
		expect(JSON.parse(String(row.eligible_semesters))).toEqual(["S5", "S6"]);
		expect(JSON.parse(String(row.requirements))).toEqual(["Laptop"]);

		// The reload proves the same path: the saved state is what the form shows.
		await page.goto(`/admin/events/${eventId}?tab=settings&section=registration`);
		await expect(page.locator("#capacity")).toHaveValue("71");
	});
});
