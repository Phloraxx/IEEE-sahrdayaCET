/**
 * One clean browser page per admin route: no shared console listeners, so a
 * failure is attributed to the page that caused it. Records every >=400
 * response and every console/page error.
 */
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const BASE = process.env.BASE || "https://staging.ieeesahrdaya.com";
const DATA = process.env.STAGING_DATA_DIR || "/home/drvij/ieee-staging-data";
const CONTAINER = process.env.STAGING_CONTAINER || execFileSync("docker", ["ps", "-q", "--filter", "name=ieee-staging"], { encoding: "utf8" }).trim().split("\n")[0];
const DIR = import.meta.dirname;
const OUT = process.env.AUDIT_OUT || "/tmp/opencode/staging-audit/shots";
const readCookieFile = (name) =>
  JSON.parse(execFileSync("docker", ["exec", CONTAINER, "cat", `/app/data/${name}`], { encoding: "utf8" }));
const admin = readCookieFile(".staging-test-session");
mkdirSync(OUT, { recursive: true });

function readFixtures() {
  const out = execFileSync("docker", ["exec", "-i", CONTAINER, "node", "--experimental-sqlite", "-"], {
    input: readFileSync(join(DIR, "fixtures.cjs")), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"],
  });
  return JSON.parse(out.trim().split("\n").pop());
}
const { ids } = readFixtures();
const EVENT_ID = process.env.EVENT_ID || ids.event;
const REG_ID = process.env.REG_ID || ids.registration;
const SOCIETY_ID = process.env.SOCIETY_ID || ids.society;
const EXECOM_ID = process.env.EXECOM_ID || ids.execom;

const routes = [
  "/admin",
  "/admin/events",
  "/admin/events/new",
  "/admin/events/registrations",
  "/admin/events/certificates",
  `/admin/events/${EVENT_ID}`,
  `/admin/events/${EVENT_ID}?tab=attendees`,
  `/admin/events/${EVENT_ID}?tab=payments`,
  `/admin/events/${EVENT_ID}?tab=certificates`,
  `/admin/events/${EVENT_ID}?tab=settings`,
  `/admin/events/${EVENT_ID}?tab=closeout`,
  `/admin/registrations/${REG_ID}`,
  "/admin/finance",
  "/admin/people",
  "/admin/people?tab=execom",
  "/admin/people?tab=access",
  "/admin/website",
  `/admin/website?society=${SOCIETY_ID}`,
  "/admin/settings",
  "/admin/check-in",
];

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const results = [];
for (const route of routes) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "__Host-ieee_session", value: admin.cookie, url: BASE, secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${String(e).slice(0, 200)}`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, "")}`);
  });
  let status = 0;
  try {
    const res = await page.goto(BASE + route, { waitUntil: "load", timeout: 45000 });
    status = res?.status() ?? 0;
    // Wait for the route's own heading, not just the shell: a slow data-health
    // query used to leave the document at the logo for longer than a fixed wait.
    await page.waitForFunction(() => {
      const text = document.querySelector("h1,h2")?.textContent?.trim() ?? "";
      return text.length > 0 && text !== "IEEE";
    }, { timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(700);
  } catch (e) {
    problems.push(`nav: ${e.message.split("\n")[0]}`);
  }
  const state = await page.evaluate(() => ({
    heading: document.querySelector("h1,h2")?.textContent?.trim().slice(0, 80) ?? "",
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    buttons: document.querySelectorAll("button").length,
  }));
  results.push({ route, status, ...state, problems: [...new Set(problems)] });
  if (["/admin/dashboard", "/admin/check-in", "/admin/certificates"].includes(route)) {
    await page.screenshot({ path: `${OUT}/sweep${route.replace(/\//g, "_")}.png` });
  }
  await ctx.close();
}
await browser.close();

let failures = 0;
for (const r of results) {
  const bad = r.status !== 200 || r.problems.length || r.overflow > 2 || !r.heading;
  if (bad) failures++;
  console.log(`${bad ? "FAIL" : "PASS"}  ${r.route}  status=${r.status} heading="${r.heading}" overflow=${r.overflow}${r.problems.length ? "\n      " + r.problems.join("\n      ") : ""}`);
}
console.log(`\n${results.length - failures}/${results.length} admin routes clean`);
process.exit(failures ? 1 : 0);
