import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signIn } from "./support/session";
import AxeBuilder from "@axe-core/playwright";
test.skip(!process.env.DESK_REVIEW, "Opt-in visual review on synthetic data");
test("branch desk review", async ({ page, context }) => {
  test.setTimeout(420000);
  const f = fixtures();
  const event = requireFixture(f.events.attendance, "event");
  const eventPath = `/admin/events/${event.id}`;
  const routes: Record<string, string> = {
    overview: "",
    "website-empty": "/societies",
    events: "/events",
    new: "/events/new",
    event: `/events/${event.id}`,
    registrations: "/events/registrations",
    registration: `/registrations/${f.registrations.attendance!.id}`,
    certificates: "/events/certificates",
    finance: "/finance",
    people: "/people",
    committee: "/people?tab=execom",
    profile: "/people?tab=execom&member=new",
    access: "/people?tab=access",
    website: "/societies",
    society: "/societies?society=soc-ieee-sb",
    settings: "/settings",
    scan: `/check-in?event=${event.id}`,
    closeout: `/events/${f.events.qualified!.id}?tab=closeout`,
  };
  for (const tab of [
    "attendees",
    "payments",
    "coupons",
    "team",
    "attendance",
    "certificates",
    "activity",
    "settings",
    "settings&section=registration",
    "settings&section=audience",
    "settings&section=questions",
    "settings&section=policies",
    "settings&section=fees",
    "settings&section=communication",
    "settings&section=preview",
  ])
    routes[`event-${tab.replace("&section=", "-")}`] = `${eventPath.slice(6)}?tab=${tab}`;
  for (const key of ["events", "people", "finance", "registrations", "certificates"])
    routes[`${key}-empty`] = `${routes[key]}?q=NoMatchingRecord`;
  const { userId } = await signIn(context);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["dark", "light"])
    for (const width of [1366, 360]) {
      await context.addCookies([
        { name: `desk-${userId}-theme`, value: theme, domain: new URL(f.baseURL).hostname, path: "/admin" },
      ]);
      await page.setViewportSize({ width, height: width === 360 ? 800 : 900 });
      for (const [name, path] of Object.entries(
        process.env.DESK_EMPTY === "1"
          ? {
              "overview-empty": "",
              "scan-empty": "/check-in",
              "settings-empty": "/settings",
              "finance-empty": "/finance?q=NoMatchingRecord",
            }
          : routes,
      )) {
        const response = await page.goto(`/admin${path}`);
        if (response?.status() !== 200) errors.push(`${name} ${response?.status()}`);
        expect(await page.locator(".desk").evaluate((el) => el.classList.contains("dark"))).toBe(theme === "dark");
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(140);
        if (name === "website-empty")
          await page.getByPlaceholder("Search by name or slug…").fill("NoMatchingRecord");

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const clipped = await page
          .locator("button:visible")
          .evaluateAll((buttons) =>
            buttons
              .filter((b) => b.scrollHeight > b.clientHeight + 4 && (b.textContent ?? "").trim())
              .map((b) => b.textContent ?? ""),
          );
        if (clipped.length) errors.push(`${width} ${name} clipped buttons ${clipped.join(", ")}`);
        if (overflow > 1) errors.push(`${name} overflow ${overflow}`);
        // The synthetic baseline fits one desktop screen — except the societies
        // directory, whose 17 rows scroll with the page by design. Trapping
        // that list in its own scroll region to pass this check is not allowed;
        // assert the natural behaviour instead (no clip, every row in the page).
        const naturalScroll = name === "website" || name === "society";
        if (
          width === 1366 &&
          !naturalScroll &&
          (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1))
        )
          errors.push(`${theme} ${name} exceeds one desktop screen`);
        if (name === "website") {
          const list = await page.locator(".soc-list").evaluate((el) => {
            const style = getComputedStyle(el);
            return {
              maxHeight: style.maxHeight,
              overflowY: style.overflowY,
              rows: el.querySelectorAll(".soc-row").length,
              clipped: el.scrollHeight > el.clientHeight + 1,
            };
          });
          if (list.maxHeight !== "none" || list.clipped || list.rows !== 17)
            errors.push(`${theme} ${name} societies list traps scroll: ${JSON.stringify(list)}`);
        }
        if (process.env.DESK_AXE && (width === 1366 || process.env.DESK_AXE === "all")) {
          const { violations } = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze();
          for (const v of violations)
            errors.push([theme, name, v.id, v.nodes.length, v.nodes[0]?.html.slice(0, 145)].join(" "));
        }
        await page.screenshot({
          path: `runs/desk/${theme}-${width}/${name}.png`,
          fullPage: true,
          animations: "disabled",
        });
      }
    }
  expect(errors).toEqual([]);
});
