import { expect, test } from "@playwright/test";
import { signIn } from "./support/session";

test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test("date teaser and all-day calendar are available without sign in", async ({
  page,
  request,
}) => {
  await page.goto("/infinia");
  await expect(page.locator("[data-pass]")).toHaveCount(1);
  await expect(page.locator("#end [data-pass]")).toHaveAttribute(
    "href",
    "/infinia-3.ics",
  );
  await expect(page.locator("#start .go")).toHaveText("Explore the fest");
  await expect(page.locator("body")).not.toContainText(/30 Dec|₹1,?600/);
  await expect(page.locator("#decode")).toHaveText("The lab opens soon.");
  await expect(page.locator("#showTracks")).toBeHidden();
  await expect(page.locator("#trackList .soon")).toBeHidden();
  await page.locator("#campusAtlas input").fill("3207");
  await expect(page.locator("#campusAtlas h2")).toContainText(
    "Decennial Block",
  );
  await page.locator("#campusAtlas .atlas-marker").nth(1).click();
  await expect(page.locator("#campusAtlas h2")).toContainText("Bio Block");
  await expect(page).toHaveURL(/infinia$/);
  const reply = await request.get("/api/session?festival=3&guide=1");
  expect(reply.headers()["cache-control"]).toContain("no-store");
  expect((await reply.json()).workshops).toEqual([]);
  const calendar = await (await request.get("/infinia-3.ics")).text();
  expect(calendar).toContain("DTSTART;VALUE=DATE:20270116");
  expect(calendar).toContain("DTEND;VALUE=DATE:20270118");
});
test("registration updates both calls to action and the six lab computers together", async ({
  page,
}) => {
  await page.route("**/api/session?festival=3&guide=1", (route) =>
    route.fulfill({
      json: {
        action: { label: "Register for INFINIA", href: "/register/synthetic" },
        owner: "unauthenticated",
        mode: "registration",
        notice: "Choose your workshop when you register",
        workshops: Array.from({ length: 6 }, (_, i) => ({
          id: `w${i}`,
          title: `Lab ${i + 1}`,
          instructor: `Tutor ${i}`,
          prerequisites: "Laptop",
          venue: "3207",
          start: "2027-01-17T04:30:00Z",
          end: "2027-01-17T07:30:00Z",
          left: i * 10,
        })),
      },
    }),
  );
  await page.goto("/infinia#workshop");
  await expect(
    page.locator('#start .go[href="/register/synthetic"], #end [data-pass][href="/register/synthetic"]'),
  ).toHaveCount(2);
  await expect(page.locator("#start nav")).not.toContainText("Register");
  await expect(page.locator("#start .lead a")).toHaveCount(1);
  await expect(page.locator(".soon")).toBeHidden();
  await page.getByRole("button", { name: "View 6 tracks" }).click();
  await expect(page.locator("#labWindow")).toBeVisible();
  await expect(page.locator(".labPosters .crt")).toHaveCount(6);
  await expect(page.locator(".labPosters button").first()).toContainText(
    "Full",
  );
  await page.getByRole("button", { name: /Lab 6/ }).click();
  await expect(page.locator(".labReadout")).toContainText("Tutor 5");
  await expect(page.locator(".labReadout")).toContainText("Laptop");
  await expect(page.locator(".labReadout a").first()).toHaveAttribute(
    "href",
    "/infinia#block-5",
  );
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await expect(page.locator("#showTracks")).toBeFocused();
});
test("existing saved workshop migrates independently of registration", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "ieee-infinia-3-flight-v1",
      JSON.stringify({ ids: ["1-1", "0-0"], stamps: ["room"] }),
    ),
  );
  await page.goto("/infinia");
  await expect(page.locator("#saveLab")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#saveLab").click();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("ieee-infinia-3-flight-v2")!),
    ),
  ).toEqual({ ids: ["crew"], stamps: ["room"] });
  await expect(page.locator("#start .go")).toHaveAttribute(
    "href",
    "#ask",
  );
});
test("room search resolves ambiguous rooms and building fragments on a small phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto("/infinia/campus#block-5");
  const current = page.locator("#atlas aside h2");
  await expect(current).toContainText("Decennial Block");
  const q = page.getByRole("searchbox");
  await q.fill("1216");
  await expect(page.locator(".atlas-picks button")).toHaveCount(2);
  await q.fill("Library");
  await expect(current).toContainText("Knowledge Center");
  await q.fill("unknown");
  await expect(current).toHaveCount(0);
  await page.getByRole("radio", { name: "2 · Locate Bio Block" }).click();
  await expect(current).toContainText("Bio Block");
  await expect(page.getByText("Daylight", { exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
test("room directory and navigation still work without scripts", async ({
  browser,
}) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    await page.goto("/infinia");
    await page.locator("#campus .campus-link").click();
    await expect(page.locator("#directory article")).toHaveCount(6);
    await page.locator("#block-5").scrollIntoViewIfNeeded();
    await expect(page.locator("#block-5")).toBeInViewport();
    await expect(page.locator("#block-5")).toContainText("3207");
  } finally {
    await page.close();
  }
});

test("closed and event-day views do not revert to Coming soon or the previous event", async ({
  page,
}) => {
  for (const [mode, workshopState, title, href] of [
    ["registration", "paused", "Registration paused", "#ask"],
    ["live", "closed", "Registration closed", "/infinia#campus"],
    ["post-event", "ended", "Workshops complete", "/my-infinia"],
  ] as const) {
    await page.route(
      "**/api/session?festival=3&guide=1",
      (route) =>
        route.fulfill({
          json: {
            mode,
            workshopState,
            owner: "unauthenticated",
            action: { href: "/infinia", label: "Explore INFINIA 3.0" },
            notice: workshopState === "paused"
              ? "Registration is temporarily paused due to high demand. We’ll reopen soon."
              : title,
            workshops: [],
          },
        }),
      { times: 1 },
    );
    await page.goto("/infinia");
    await expect(page.locator("#trackList .soon strong")).toHaveText(title);
    if (workshopState === "paused") {
      await expect(page.locator("#trackList .soon p")).toContainText(/high demand.*reopen soon/i);
      await expect(page.locator("[data-opening]")).toContainText(/high demand.*reopen soon/i);
    }
    await expect(page.locator("#start .go")).toHaveAttribute(
      "href",
      href,
    );
    await expect(page.locator(".tracks article")).toHaveCount(0);
  }
});

test("site search recognises both blocks, then opens a unique room in the guide", async ({
  page,
}) => {
  await page.goto("/infinia");
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: /Search pages/ });
  await box.fill("1216");
  for (const name of [/Main Block/, /Bio Block/])
    await expect(page.getByRole("option", { name })).toBeVisible();
  await box.fill("3207");
  await page.getByRole("option", { name: /Decennial Block/ }).click();
  await expect(page).toHaveURL(/\/infinia#block-5$/);
  await expect(page.locator("#atlas aside h2")).toContainText(
    "Decennial Block",
  );
});

test("organiser desk starts closed with no canonical event", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/admin/infinia");
  await expect(
    page.getByRole("heading", { name: "Registration is closed" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enable within booking window" }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View events" })).toHaveAttribute(
    "href",
    "/admin/events",
  );
});
