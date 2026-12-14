/**
 * Session behaviour in the browser.
 *
 * The app has no client-side auth state to get wrong: the session is an opaque
 * HttpOnly cookie the browser cannot read, and the UI asks `/api/session` who
 * the user is. These cases pin what a visitor sees before and after that
 * answer, and that the OAuth popup lands on an app-owned page.
 */
import { expect, test } from "@playwright/test";
import { hasSessionFixture, signIn } from "./support/session";

test.describe("session-aware UI", () => {
	test("an anonymous visitor sees sign-in and no account menu", async ({ page }) => {
		let workspaceRequests = 0;
		await page.route("**/api/workspace/me", (route) => {
			workspaceRequests += 1;
			return route.fulfill({ status: 500, body: "must not run for an anonymous visitor" });
		});

		await page.goto("/pricing");
		await page.getByRole("button", { name: "Open more navigation" }).click();
		await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "My Events" })).toHaveCount(0);
		expect(workspaceRequests).toBe(0);
	});

	test("a signed-in visitor gets the account and workspace actions", async ({ page }) => {
		test.skip(!hasSessionFixture(), "E2E_SQLITE_PATH is not configured");
		await signIn(page.context());

		await page.goto("/pricing");
		await expect(page.getByRole("button", { name: "Open more navigation" })).toBeVisible();
		await page.getByRole("button", { name: "Open more navigation" }).click();
		await expect(page.getByRole("link", { name: "My Events" })).toBeVisible();
		await expect(page.getByRole("link", { name: "IEEE Workspace" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
	});

	test("the OAuth popup lands on an app-owned page, not an admin console", async ({ page }) => {
		const response = await page.goto("/_/#/auth/oauth2-redirect-failure");
		expect(response?.status()).toBe(200);
		await expect(page.locator("[data-oauth-popup-result]")).toBeVisible();
		await expect(page.getByRole("heading", { name: "Sign-in did not complete." })).toBeVisible();

		await page.goto("/_/");
		await expect(page.getByText(/This page exists only to finish authentication/i)).toBeVisible();
	});
});
