/**
 * Admin pages against the ported app.
 *
 * The older `admin-authenticated.e2e.ts` targets the PocketBase architecture:
 * it refreshes a JWT at `/api/collections/users/auth-refresh` and drops
 * `pocketbase_auth` into localStorage. Neither exists any more — auth is an
 * opaque token in a `__Host-` cookie, verified server-side — so that spec cannot
 * pass and is skipped without a fixture token.
 *
 * This spec proves what the port actually needs: every admin page renders, and
 * every data call it makes answers. Any non-2xx on an `/api/` request is a
 * failure — a 404 means a surface is still unported, a 400 means the endpoint
 * could not compile the filter or sort the page sent. The network log is
 * written to `runs/playwright-admin/network.json` as evidence.
 */

import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE_URL, COOKIE, DB_PATH, mintSession } from "./support/session";
const OUT_DIR = process.env.E2E_NETWORK_LOG_DIR || "runs/playwright-admin";

const PAGES: Array<[string, RegExp]> = [
	["/admin/dashboard", /dashboard|operations|attention|event/i],
	["/admin/events", /event/i],
	["/admin/registrations", /registration|attendee/i],
	["/admin/payments", /payment|collected/i],
	["/admin/certificates", /certificate/i],
	["/admin/societies", /society|societies/i],
	["/admin/execom", /execom|committee|member/i],
	["/admin/users", /user|member/i],
	["/admin/access", /access|role|assignment/i],
	["/admin/check-in", /check.?in|attendee/i],
	["/admin/data-health", /health|integrity|data/i],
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
		const { token } = mintSession();
		await context.addCookies([
			{
				name: COOKIE,
				value: token,
				url: BASE_URL,
				httpOnly: true,
				secure: BASE_URL.startsWith("https://"),
				sameSite: "Lax",
			},
		]);
	});

	test.afterAll(() => {
		writeFileSync(join(OUT_DIR, "network.json"), JSON.stringify(network, null, 2));
	});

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
					url: url.replace("http://127.0.0.1:3100", ""),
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
