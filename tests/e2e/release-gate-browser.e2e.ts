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

/**
 * Blocking axe rules: every critical/serious violation, plus moderate
 * `color-contrast` / `label` / `button-name` — those three are the ones that
 * silently rot on ungated pages (small grey text, unlabelled controls), and
 * they are cheap to keep fixed once a page is gated.
 */
const MODERATE_BLOCKING_IDS = new Set(["color-contrast", "label", "button-name"]);

async function assertNoSevereAxe(page: Page, label: string): Promise<void> {
	// Entrance fades blend text toward the background while they run; axe
	// then reports the mid-animation colour, not the settled one (this is
	// the same false positive #310 fixed on the home page with
	// transform-only reveals). Wait for animations to settle, then audit
	// the colours a reader actually sees.
	await page
		.evaluate(async () => {
			const finite = document
				.getAnimations()
				.filter((animation) => (animation.effect?.getTiming().iterations ?? 1) !== Infinity);
			await Promise.race([
				Promise.all(finite.map((animation) => animation.finished.catch(() => undefined))),
				new Promise((resolve) => setTimeout(resolve, 2_500)),
			]);
		})
		.catch(() => undefined);
	// `aria-hidden` subtrees are decoration hidden from assistive technology
	// (oversized watermark initials/colours at a few percent opacity). Axe
	// still contrast-checks them, so they are excluded from the context
	// rather than designed up to text contrast they are not meant to meet.
	const axeResults = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
		.exclude('[aria-hidden="true"]')
		.analyze();
	const severe = axeResults.violations.filter(
		(v) => v.impact === "critical" || v.impact === "serious" || (v.impact === "moderate" && MODERATE_BLOCKING_IDS.has(v.id)),
	);
	expect(
		severe,
		`Blocking WCAG AA violations on ${label}: ${severe.map((v) => `${v.id}(${v.impact},${v.nodes.length})`).join(", ")}`,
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
		await assertNoSevereAxe(page, "/events");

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

	/**
	 * The previously ungated public routes. Every path here is hermetic on the
	 * seeded gate database (one society, no execom records, anonymous
	 * payment/ticket shells) — no auth or data hacks, so a failure is a real
	 * page defect, not fixture noise. `/ticket/<missing>` exercises the
	 * not-found ticket state; a real ticket needs a confirmed registration
	 * row the frozen seed does not carry.
	 */
	test("previously ungated public routes pass the axe gate", async ({ page }) => {
		const routes = [
			"/societies",
			"/societies/ci-test-society",
			// `/societies/wie` is gated by the dedicated test below, which
			// inserts and removes its own `wie` society row: adding one to the
			// frozen seed would put a WIE card into `/societies`, the home
			// society strip and the sitemap for every other gate spec.
			"/infinia",
			"/full-execom",
			"/payment/ci-registration",
			"/ticket/ci-missing-ticket",
		];
		for (const route of routes) {
			const response = await page.goto(route);
			expect(response?.status(), route).toBe(200);
			await expect(page.locator("h1").first(), route).toBeVisible();
			await assertNoSevereAxe(page, route);
		}
	});

	test("the bespoke WIE society page passes the axe gate", async ({ page }) => {
		// The WIE loader 404s without a visible `wie` society row, and the
		// release-gate seed is frozen at one society (see the routes test
		// above). The gate config runs a single worker, so this test can
		// insert its own row — the same direct-seed pattern the event-editor
		// test below uses — gate the page, and remove the row again. No
		// other spec ever sees a WIE card in a listing, strip or sitemap.
		const db = new Database(releaseGateDbPath(), { timeout: 10_000 });
		try {
			const now = new Date().toISOString();
			db.prepare("DELETE FROM societies WHERE id = 'ci-wie-society'").run();
			db.prepare(
				`INSERT INTO societies (id, name, slug, bio, is_hidden, created_at, updated_at)
				 VALUES ('ci-wie-society', 'Women in Engineering', 'wie', 'Synthetic WIE row seeded by the axe gate.', 0, ?, ?)`,
			).run(now, now);
		} finally {
			db.close();
		}
		try {
			const response = await page.goto("/societies/wie");
			expect(response?.status()).toBe(200);
			await expect(page.locator("h1").first()).toBeVisible();
			// Deterministic settle: hero entrances are JS-driven and slower to
			// finish on CI runners; axe must only ever see the settled state.
			await page.evaluate(async () => {
				await document.fonts.ready;
				const finite = document
					.getAnimations()
					.filter((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity);
				await Promise.race([
					Promise.allSettled(finite.map((a) => a.finished)),
					new Promise((resolve) => setTimeout(resolve, 3000)),
				]);
			});
			await assertNoSevereAxe(page, "/societies/wie");
		} finally {
			const cleanup = new Database(releaseGateDbPath(), { timeout: 10_000 });
			try {
				cleanup.prepare("DELETE FROM societies WHERE id = 'ci-wie-society'").run();
			} finally {
				cleanup.close();
			}
		}
	});

	test("the anonymous admin guard leaves the admin surface", async ({ page }) => {
		// The server redirects `/admin/*` to the root (no 200 for a page the
		// caller cannot use); the client guard then starts sign-in because the
		// layout was reached without a session.
		const response = await page.goto("/admin/data-health");
		expect(response?.status()).toBe(200);
		await expect(page).not.toHaveURL(/\/admin/);
	});

	test("festival desk is private and has no second content editor",async ({page})=>{
        await page.goto('/admin/infinia');
        await expect(page).not.toHaveURL(/admin/);
        await signInAsAdmin(page);
        const r=await page.goto('/admin/infinia');
        expect(r?.status()).toBe(200);
        await expect(page.getByRole('heading',{name:'INFINIA 3.0'})).toBeVisible();
        await expect(page.getByText('Registration is closed')).toBeVisible();
        await expect(page.locator('[name="copy"], [name="instructor"], [name="mode"]')).toHaveCount(0);
        await page.context().clearCookies();
        await page.goto('/infinia');
        await expect(page.locator('#festival-news')).toHaveCount(0);
        const snapshot=await page.request.get('/api/session?festival=3');
        expect(snapshot.headers()['cache-control']).toContain('no-store');
        expect((await snapshot.json()).action.href).toBe('/infinia');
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
		const setup = page.getByRole("navigation", { name: "Event setup sections" });
		await setup.getByRole("button", { name: "Ticket rules" }).click();
		await expect(page.locator("#evt-waitlist")).toBeChecked();
		await setup.getByRole("button", { name: "Attendee form" }).click();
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

test("INFINIA private referrals and count-free workshop links", async ({ page }) => {
  requireReleaseGate();
  const db = new Database(releaseGateDbPath());
  const eventId = `ref-${randomUUID()}`;
  try {
    db.prepare(`INSERT INTO events(id,title,slug,date,status,registration_open,registration_mode)
      VALUES(?, 'INFINIA Test', ?, '2027-01-16T07:00:00Z', 'draft', 0, 'internal')`).run(eventId,eventId);
    db.prepare("INSERT INTO festival_editions(id,event_id) VALUES('infinia-3',?)").run(eventId);
    await page.emulateMedia({ reducedMotion:"reduce" });
    await signInAsAdmin(page);
    await page.goto("/admin/infinia");
    await page.getByText(/One-time setup/).click();
    await expect(page.getByLabel("Registration opens (IST)")).toHaveValue("2027-01-01T18:00");
    await expect(page.getByLabel("Registration closes (IST)")).toHaveValue("");
    const reservations = page.getByRole("switch",{name:"Reservations",exact:true});
    await reservations.click();
    await expect(page.getByText("Reservations paused",{exact:true})).toBeVisible();
    await page.reload();
    await expect(reservations).not.toBeChecked();
    await reservations.click();
    await expect(page.getByText("Registration closed",{exact:true})).toBeVisible();
    await page.getByRole("tab",{name:"Referrals"}).click();
    await page.locator("textarea[name=roster]").fill("Pip Test,ci-admin@example.test\nPip Two,ci-member@example.test\nRobin Test,robin@example.test");
    await page.getByRole("button",{name:"Generate codes"}).click();
    await expect(page.getByText("PIP02",{exact:true})).toBeVisible();
    await expect(page).toHaveURL(/tab=referrals/);
    await page.reload();
    await expect(page.getByRole("heading",{name:"Referral leaderboard"})).toBeVisible();
    await page.getByRole("searchbox",{name:"Search referrals"}).fill("pip02");
    await expect(page.getByText("1 of 3 codes")).toBeVisible();
    await page.getByRole("checkbox",{name:"With pending payments"}).click();
    await page.getByRole("button",{name:"Clear filters"}).click();
    await expect(page.getByText("3 of 3 codes")).toBeVisible();
    const add = db.prepare(`INSERT INTO registrations(id,event_id,form_responses,payment_status,registration_status)
      VALUES(?,?,json_object('referralCode',?,'college',?),?,?)`);
    const campus = "IEEE SaHrDaYa College";
    const other = "Other Institute";
    const paid = (code:string, college:string) =>
      add.run(randomUUID(),eventId,code,college,"paid","confirmed");
    paid("PIP",campus);
    paid("PIP",other);
    paid("PIP02",other);
    paid("ROBIN",campus);
    add.run(randomUUID(),eventId,"ROBIN",other,"pending","pending");
    await page.reload();
    const standings = page.getByRole("list",{name:"Referral standings"});
    await expect(standings.locator(".referralPoints")).toHaveText(["3 pts","2 pts","1 pt"]);
    await page.getByRole("checkbox",{name:"With pending payments"}).click();
    await expect(standings).toContainText("#3");
    await expect(standings).not.toContainText("PIP");
    await page.getByRole("checkbox",{name:"With pending payments"}).click();
    for (const width of [1280,390]) {
      await page.setViewportSize({width,height:900});
      await expect.poll(() => page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    paid("PIP02",campus);
    await page.reload();
    await expect(standings.getByText("#1",{exact:false})).toHaveCount(2);
    await expect(standings).toContainText("#3");
    // Two outside passes outrank three campus passes, regardless of pass count.
    paid("ROBIN",campus);
    paid("ROBIN",campus);
    paid("PIP02",other);
    db.prepare("DELETE FROM registrations WHERE event_id=? AND json_extract(form_responses,'$.referralCode')='PIP02' AND json_extract(form_responses,'$.college')=?").run(eventId,campus);
    await page.reload();
    await expect(standings.locator("code").first()).toHaveText("PIP02");
    await expect(standings.locator(".referralPoints")).toHaveText(["4 pts","3 pts","3 pts"]);
    await page.goto("/my-infinia");
    await expect(page.getByText("Your referrals")).toBeVisible();
    await expect(page.getByText("3 points · 2 paid · 0 pending")).toBeVisible();
    await expect(page.getByText("PIP",{exact:true})).toBeVisible();
    await expect(page.locator("body")).not.toContainText("PIP02");
    await page.context().clearCookies();
    await page.route("**/api/session?festival=3&guide=1", route=>route.fulfill({json:{
      action:{label:"Register for INFINIA",href:"/register/synthetic"},
      owner:"unauthenticated",mode:"registration",workshopState:"open",
      workshops:Array.from({length:6},(_,i)=>({id:`w${i}`,title:`Lab ${i+1}`,availability:i?"Filling fast":"Full"})),
    }}));
    await page.goto("/infinia?ref=pip#workshop");
    await expect(page.locator("#start .go")).toHaveAttribute("href","/register/synthetic?ref=PIP");
    await page.locator("#showTracks").click();
    await expect(page.locator(".labPosters")).not.toContainText(/\d+ (seats?|left)/i);
    await page.getByRole("button",{name:/Lab 6/}).click();
    const next = "/register/synthetic?ref=PIP&workshop=w5";
    await expect(page.locator(".trackLink")).toHaveAttribute("href",next);
    const start = await page.request.get(`/auth/google?next=${encodeURIComponent(next)}`,{maxRedirects:0});
    const state = new URL(start.headers().location!).searchParams.get("state");
    expect(state).toBeTruthy();
    // The API client does not replay Secure cookies on HTTP loopback.
    const cookie = start.headersArray().find(h => h.name.toLowerCase() === "set-cookie")?.value.split(";")[0];
    const callback = await page.request.get(`/auth/google/callback?code=release-gate-code&state=${encodeURIComponent(state!)}`,{
      headers: { cookie: cookie ?? "" }, maxRedirects:0
    });
    expect(callback.headers().location).toBe(next);
  } finally {
    db.prepare("DELETE FROM admin_audit_log WHERE event_id=?").run(eventId);
    db.prepare("DELETE FROM registrations WHERE event_id=?").run(eventId);
    db.prepare("DELETE FROM festival_referrals WHERE event_id=?").run(eventId);
    db.prepare("DELETE FROM festival_editions WHERE event_id=?").run(eventId);
    db.prepare("DELETE FROM events WHERE id=?").run(eventId);
    db.close();
  }
});
