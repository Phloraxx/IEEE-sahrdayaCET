/**
 * The seven workspaces.
 *
 * Auth is an opaque token in a `__Host-` cookie, verified server-side, so this
 * spec mints a session row and installs the cookie rather than seeding a token
 * into localStorage.
 *
 * Each destination is answered by its own loader: the page arrives with its data
 * rather than fetching it afterwards. The spec therefore proves three things per
 * destination — it renders, its content is the data (not an error boundary), and
 * any call it still makes to an interactive island answers. The retired
 * addresses are redirects, and that is asserted too, so a bookmark keeps working.
 * The network log is written to `runs/playwright-admin/network.json` as evidence.
 */

import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE_URL, DB_PATH, signIn } from "./support/session";
const OUT_DIR = process.env.E2E_NETWORK_LOG_DIR || "runs/playwright-admin";

const PAGES: Array<[string, RegExp]> = [
	["/admin", /attention|upcoming|activity/i],
	["/admin/events", /catalogue|event/i],
	["/admin/events/registrations", /registration/i],
	["/admin/events/certificates", /certificate/i],
	["/admin/finance", /collected|ledger/i],
	["/admin/people", /account|member|people/i],
	["/admin/people?tab=execom", /committee|member/i],
	["/admin/people?tab=access", /appointment|assignment/i],
	["/admin/societies", /societ/i],
	["/admin/website", /societ/i],
	["/admin/settings", /findings|record counts/i],
	["/admin/check-in", /check.?in|attendee/i],
];

/** Every retired address, and where it goes now. */
const RETIRED: Array<[string, string]> = [
	["/admin/dashboard", "/admin"],
	["/admin/payments", "/admin/finance"],
	["/admin/data-health", "/admin/settings"],
	["/admin/users", "/admin/people"],
	["/admin/access", "/admin/people?tab=access"],
	["/admin/execom", "/admin/people?tab=execom"],
	["/admin/registrations", "/admin/events/registrations"],
	// /admin/website is not retired-redirected: it mounts the societies
	// module directly so a stale form post to the old address still works.
];

interface NetworkEntry {
	page: string;
	method: string;
	url: string;
	status: number;
	resourceType: string;
}

test.describe("Admin pages on the ported app", () => {
	test.skip(!DB_PATH, "E2E_SQLITE_PATH is not configured");

	const network: NetworkEntry[] = [];

	test.beforeAll(() => {
		mkdirSync(OUT_DIR, { recursive: true });
	});

	test.beforeEach(async ({ context }) => {
		// The seeded admin session; the helper installs the app's own cookie
		// encoding, which a raw token would fail to satisfy.
		await signIn(context);
	});

	test.afterAll(() => {
		writeFileSync(join(OUT_DIR, "network.json"), JSON.stringify(network, null, 2));
	});

	for (const [from, to] of RETIRED) {
		test(`${from} redirects to ${to}`, async ({ page }) => {
			const response = await page.goto(from);
			expect(response?.status()).toBeLessThan(400);
			expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(to);
		});
	}

	for (const [path, expected] of PAGES) {
		test(`${path} renders with no failed data call`, async ({ page }) => {
			const consoleErrors: string[] = [];
			const failed: NetworkEntry[] = [];

			page.on("console", (message) => {
				if (message.type() === "error") consoleErrors.push(message.text());
			});
			page.on("response", (response) => {
				const request = response.request();
				const url = response.url();
				if (!url.includes("/api/")) return;
				const entry: NetworkEntry = {
					page: path,
					method: request.method(),
					url: url.replace(BASE_URL, ""),
					status: response.status(),
					resourceType: request.resourceType(),
				};
				network.push(entry);
				// Any non-2xx is a data call that did not answer: a 404 is an
				// unported surface, a 400 is a filter/sort the endpoint could not
				// compile, a 5xx is a bug. The actor is a full admin, so a 401/403
				// here would itself be a finding rather than an expected refusal.
				if (entry.status >= 400) failed.push(entry);
			});

			const response = await page.goto(path, { waitUntil: "networkidle" });
			expect(response?.status(), `${path} should not 5xx`).toBeLessThan(500);

			// The page rendered something recognisable, not an error boundary.
			await expect(page.locator("body")).toContainText(expected, { timeout: 15_000 });

			// Every data call answers. The network log keeps the full evidence.
			expect(failed, `${path} made a failed data call: ${JSON.stringify(failed)}`).toEqual([]);

			// A console error that names a failed fetch is a real failure; other
			// console noise (React dev warnings) is not what this spec is about.
			const dataErrors = consoleErrors.filter((text) =>
				/failed to fetch|404|not found|no route matches/i.test(text),
			);
			expect(dataErrors, `${path} logged a data error`).toEqual([]);
		});
	}
});
