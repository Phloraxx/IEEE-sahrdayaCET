import { test, expect, type Page } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signIn, signInAs } from "./support/session";

const f = fixtures();
const booking = requireFixture(f.registrations.attendee, "the attendee ticket");
const event = requireFixture(f.events.attendee, "the attendee event");
const ready = (page: Page) =>
  expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");

test("keyboard search filters an anonymous public projection locally, then opens the event", async ({
  page,
}) => {
  await signInAs(page.context(), booking.email);
  await page.goto("/my-events");
  await ready(page);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  const directory = page.waitForResponse("**/search-index.json");
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: /Search pages/ });
  await expect(box).toBeFocused();
  const response = await directory;
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.request().headerValue("cookie")).toBeNull();
  const items = await response.json();
  expect(
    items.some((item: { title: string }) => item.title === event.title),
  ).toBe(true);
  for (const item of items) {
    expect(
      Object.keys(item).every((k) =>
        ["title", "section", "href", "aliases", "kind"].includes(k),
      ),
    ).toBe(true);
    expect(item.href).toMatch(
      /^(?:\/(events|societies)\/[^/?#]+|\/(?:societies\/[^/?#]+|teams)#member-[\w%-]+)$/,
    );
  }
  expect(JSON.stringify(items)).not.toMatch(
    /ci-private|@example\.test|whatsapp\.com/,
  );
  await box.fill("neverSendThisQuery-542");
  await expect(page.getByText(/No matches/)).toBeVisible();
  await box.fill("");
  await box.press("ArrowDown");
  await expect(box).toHaveAttribute("aria-activedescendant", "find-1");
  await box.fill(event.title);
  await box.press("Enter");
  await expect(page).toHaveURL(`/events/${event.slug}`);
  expect(urls.join(" ")).not.toContain("neverSendThisQuery");
});

test("More opens search on a short phone, closes to its trigger and retains page actions without the index", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/search-index.json", (r) => r.abort());
  await page.goto("/about");
  await ready(page);
  const more = page.getByRole("button", { name: "Open more navigation" });
  await more.click();
  await page.getByRole("button", { name: "Search website" }).click();
  const box = page.getByRole("combobox", { name: /Search pages/ });
  await expect(page.getByText(/Directory unavailable/)).toBeVisible();
  await expect(box).toBeFocused();
  await box.fill("campus");
  await expect(
    page.getByRole("option", { name: /Campus directions/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await box.press("Escape");
  await expect(more).toBeFocused();
  await page.keyboard.press("Meta+k");
  await box.fill("membership");
  await box.press("Enter");
  await expect(page).toHaveURL("/about#membership");
  await expect(page.locator("#membership")).toBeInViewport();
});

test.describe("Entry code recovery", () => {
  // This case intercepts the QR request; Service Worker startup races network
  // interception in Chromium. The following case tests the real offline worker.
  test.use({ serviceWorkers: "block" });
  test("a failed code retries and opens a stationary mobile pass with a readable ID", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page.context(), booking.email);
    await page.route("**/qr.png", (r) => r.abort(), { times: 1 });
    await page.goto(`/ticket/${booking.ticketId}`, {
      waitUntil: "domcontentloaded",
    });
    await ready(page);
    await page.getByRole("button", { name: "Retry QR code" }).click();
    const button = page.getByRole("button", { name: "Enlarge QR" });
    await button.click();
    const gate = page.getByRole("dialog", { name: "Event check-in" });
    await expect(gate).toContainText(booking.ticketId!);
    const qr = gate.getByRole("img", { name: "Admission QR" });
    await expect
      .poll(() => qr.evaluate((e) => (e as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await expect(qr).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
  });
});

test("only the offline page is stored, a personal navigation can recover without caching private data", async ({
  page,
  context,
}) => {
  await signInAs(context, booking.email);
  await page.goto("/install");
  await ready(page);
  await expect(
    page.getByRole("heading", { name: /Install IEEE Sahrdaya/ }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await page.goto(`/ticket/${booking.ticketId}`);
  await ready(page);
  await page.goto("/my-events");
  await ready(page);
  const keys = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys())
        urls.push(new URL(req.url).pathname);
    return urls;
  });
  expect(keys).toEqual(["/offline.html"]);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Connection lost." }),
    ).toBeVisible();
    expect(await page.content()).not.toContain(booking.ticketId);
    expect(
      await page.evaluate(() =>
        fetch("/api/session").then(
          () => true,
          () => false,
        ),
      ),
    ).toBe(false);
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole("link", { name: /Try again/ }).click();
  await expect(page.getByRole("heading", { name: "My events." })).toBeVisible();
});

test("manifest assets load and a missing document stays a 404 with server-rendered recovery", async ({
  browser,
  baseURL,
  request,
}) => {
  const manifest = await (await request.get("/site.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) {
    const result = await request.get(icon.src);
    expect(result.headers()["content-type"]).toContain("image/png");
    const bytes = await result.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(
      icon.sizes,
    );
  }
  const page = await browser.newPage({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 320, height: 568 },
  });
  try {
    const response = await page.goto("/not-an-ieee-page");
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Browse events" }),
    ).toHaveAttribute("href", "/events");
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(320);
  } finally {
    await page.close();
  }
});

test("admin keyboard search remains exclusive to staff Find", async ({
  page,
}) => {
  await signIn(page.context());
  await page.goto("/admin");
  await ready(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".branch-find")).toHaveCount(0);
});

test("public ExeCom and society filters find a person by role, core name or short code", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/events");
  await ready(page);
  const box = page.getByRole("combobox", { name: /Search pages/ });
  const open = async (label: string) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(box).toBeFocused();
  };
  await open("ExeCom");
  await box.fill("wie treasurer");
  await expect(
    page.getByRole("option", { name: /Sneha Thomas/ }),
  ).toBeVisible();
  await box.press("Enter");
  const target = page.locator('[id^="member-"]:focus');
  await expect(page).toHaveURL(/#member-e2e-execom-4$/);
  await expect(target).toContainText("Sneha Thomas");
  await expect(target).toBeInViewport();
  await open("ExeCom");
  await box.fill("Ananya");
  await page.getByRole("option", { name: /Vice Chairperson/ }).click();
  await expect(page).toHaveURL(/#member-e2e-execom-2$/);
  await expect(target).toContainText("Ananya Menon");
  await expect(target).toBeInViewport();
  await open("Societies");
  await box.fill("cs");
  await expect(page.getByRole("option").first()).toContainText(
    "Computer Society",
  );
  await box.fill("hidden");
  await expect(page.getByText(/No matches/)).toBeVisible();
  await box.fill("wie");
  await page.getByRole("option", { name: /Women in Engineering/ }).click();
  await expect(page).toHaveURL(/\/societies\/wie/);
});

test("install command retains a single-use browser prompt, then offers instructions rather than claiming success", async ({
  page,
}) => {
  await page.goto("/events");
  await ready(page);
  await page.evaluate(() => {
    const prompt = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt: async () => {
          document.documentElement.dataset.prompted = "once";
          return { outcome: "dismissed" };
        },
      },
    );
    window.dispatchEvent(prompt);
  });
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: /Search pages/ }).fill("pwa");
  await page.getByRole("option", { name: /Install IEEE/ }).click();
  await expect(
    page.getByText("Confirm in your browser to finish."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Install app", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-prompted", "once");
  await expect(page.getByText("Android or desktop")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(page.getByText(/is installed on this device/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Install app", exact: true }),
  ).toHaveCount(0);
});
