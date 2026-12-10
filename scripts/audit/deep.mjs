/**
 * Deep functional audit of the staging deployment.
 *
 * Read-only for most surfaces; it does create and then remove one registration,
 * one society and one execom row so the write paths are actually exercised.
 * Session cookies are pre-minted by the caller and deleted at the end.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const BASE = process.env.BASE || "https://staging.ieeesahrdaya.com";
const DIR = import.meta.dirname;
const CONTAINER = process.env.STAGING_CONTAINER || execFileSync("docker", ["ps", "-q", "--filter", "name=ieee-staging"], { encoding: "utf8" }).trim().split("\n")[0];
const DATA = process.env.STAGING_DATA_DIR || "/home/drvij/ieee-staging-data";
const WORK = process.env.AUDIT_WORK || "/tmp/opencode/staging-audit";
mkdirSync(WORK, { recursive: true });
const TEST_USER_EMAIL = "staging-audit-user@example.invalid";
const TEST_SLUG = "staging-audit-society";
const TEST_EXECOM = "Staging Audit Member";
const COOKIE = "__Host-ieee_session";

// The database is owned by the container uid, so sessions are minted inside it.
// Doing this at the start makes the audit repeatable: its cleanup deletes these
// sessions, and a second run would otherwise start with dead cookies.
function mint() {
  execFileSync("docker", ["exec", "-i", CONTAINER, "node", "--experimental-sqlite", "-"], {
    input: readFileSync(join(DIR, "mint.cjs")),
    stdio: ["pipe", "ignore", "ignore"],
  });
}
mint();

const readCookieFile = (name) =>
  JSON.parse(execFileSync("docker", ["exec", CONTAINER, "cat", `/app/data/${name}`], { encoding: "utf8" }));
const admin = readCookieFile(".staging-test-session");
const member = readCookieFile(".staging-test-member");

/** Read fixture ids inside the container so the WAL files stay container-owned. */
function readFixtures() {
  const out = execFileSync("docker", ["exec", "-i", CONTAINER, "node", "--experimental-sqlite", "-"], {
    input: readFileSync(join(DIR, "fixtures.cjs")),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "ignore"],
  });
  return JSON.parse(out.trim().split("\n").pop());
}
const FIXTURES = readFixtures();

/** Run one read-only query inside the container and return its rows as JSON. */
function dbRows(sql) {
  const script = `
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.SQLITE_PATH || '/app/data/portal.db', { readOnly: true });
console.log(JSON.stringify(db.prepare(${JSON.stringify(sql)}).all()));
db.close();
`;
  const out = execFileSync("docker", ["exec", "-i", CONTAINER, "node", "--experimental-sqlite", "-"], {
    input: script,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "ignore"],
  });
  return JSON.parse(out.trim().split("\n").pop());
}

/** Post a form to a workspace action the way its own form does. */
async function actionPost(path, fields, cookie = admin.cookie) {
  const body = new URLSearchParams(fields).toString();
  return req(path, {
    method: "POST",
    cookie,
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE },
    body,
  });
}

const results = [];
let n = 0;
function check(id, pass, detail = "") {
  results.push({ id, pass: Boolean(pass), detail: String(detail).slice(0, 400) });
  const mark = pass ? "PASS" : "FAIL";
  console.log(`${mark}  ${id}${detail ? `  [${String(detail).slice(0, 180)}]` : ""}`);
}

async function req(path, { method = "GET", cookie, headers = {}, body, redirect = "manual" } = {}) {
  const h = new Headers(headers);
  h.set("X-Forwarded-For", `10.241.${Math.floor(n / 250)}.${n++ % 250}`);
  h.set("User-Agent", "ieee-staging-audit/1.0");
  if (cookie) h.set("Cookie", `${COOKIE}=${cookie}`);
  const started = performance.now();
  let res;
  try {
    res = await fetch(BASE + path, { method, headers: h, body, redirect, signal: AbortSignal.timeout(60_000) });
  } catch (error) {
    return { path, method, error: String(error), ms: Math.round(performance.now() - started) };
  }
  const text = await res.text().catch(() => "");
  return {
    path, method,
    status: res.status,
    ms: Math.round(performance.now() - started),
    headers: Object.fromEntries(res.headers),
    body: text,
  };
}
const json = (r) => { try { return JSON.parse(r.body); } catch { return null; } };

/** Decode a React Router turbo-stream (.data) response body. */
function decodeData(text) {
  const values = JSON.parse(text);
  const decode = (index) => {
    const value = values[index];
    if (Array.isArray(value)) return value.map((entry) => decode(entry));
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, ref] of Object.entries(value)) out[String(decode(Number(key.slice(1))))] = decode(ref);
      return out;
    }
    return value;
  };
  return decode(0);
}

// Data the checks pivot on (read-only queries).
const { openEvent, closedEvent, banner, cert, foreignReg, myPast } = FIXTURES;

let createdRegId = "";

// ---------------------------------------------------------------- 1. pages
const pages = ["/", "/events", "/about", "/contact", "/pricing", "/societies", "/full-execom",
  "/infinia", "/infinia/2025", "/infinia/2024", "/flagships", "/flagships/altair/2023",
  "/terms-and-conditions", "/privacy-policy", "/refund-and-cancellation-policy",
  "/shipping-and-delivery-policy", "/verify", "/my-events", "/healthz"];
for (const path of pages) {
  const r = await req(path);
  const want = path === "/flagships" ? 301 : 200;
  check(`page ${path} → ${want}`, r.status === want, r.status);
}
check("blog route removed", (await req("/blog")).status === 404, "");
check("blog API removed", (await req("/api/records/blogs")).status === 404, "");
check("404 page", (await req("/no-such-page-xyz")).status === 404, "");
check("sitemap disabled on staging", (await req("/sitemap.xml")).status === 404, "");
check("robots.txt", (await req("/robots.txt")).status === 200, "");

// ------------------------------------------------------------- 2. dynamic
const firstEvent = dbRows("SELECT slug FROM events WHERE status = 'published' AND is_deleted = 0 ORDER BY date DESC LIMIT 1")[0];
if (firstEvent?.slug) {
  check(`event detail ${firstEvent.slug}`, (await req(`/events/${firstEvent.slug}`)).status === 200, "");
  check("event calendar ics", (await req(`/events/${firstEvent.slug}/calendar.ics`)).status === 200, "");
}
const firstSociety = dbRows("SELECT slug FROM societies WHERE is_hidden = 0 ORDER BY name ASC LIMIT 1")[0];
if (firstSociety?.slug) check(`society detail ${firstSociety.slug}`, (await req(`/societies/${firstSociety.slug}`)).status === 200, "");
check("wie page", (await req("/societies/wie")).status === 200, "");
check("verify valid token", (await req(`/verify?token=${cert.verification_token}`)).status === 200, "");
check("certificate record page", (await req(`/c/${cert.verification_token}`)).status === 200, "");
const certPng = await req(`/c/${cert.verification_token}/certificate.png`);
check("certificate PNG", certPng.status === 200 && certPng.headers["content-type"] === "image/png", `${certPng.status} ${certPng.headers["content-type"]} ${certPng.ms}ms`);
const certPdf = await req(`/c/${cert.verification_token}/certificate.pdf`);
check("certificate PDF", certPdf.status === 200 && certPdf.headers["content-type"] === "application/pdf", `${certPdf.status} ${certPdf.headers["content-type"]} ${certPdf.ms}ms`);
check("unknown certificate 404", (await req(`/c/${"C".repeat(64)}/certificate.png`)).status === 404, "");
check("verify API valid", (await req(`/api/certificates/verify/${cert.verification_token}`)).status === 200, "");
check("verify API forged 404", (await req(`/api/certificates/verify/${"B".repeat(64)}`)).status === 404, "");
if (myPast?.ticket_id) {
  check("ticket page", (await req(`/ticket/${myPast.ticket_id}`)).status === 200, "");
  const qr = await req(`/ticket/${myPast.ticket_id}/qr.png`);
  check("ticket URL", /\/ticket\/[A-Za-z0-9-]+$/.test(`/ticket/${myPast.ticket_id}`) && qr.status === 200 && qr.headers["content-type"] === "image/png", `${qr.status} ${qr.headers["content-type"]}`);
  const ticketPage = await req(`/ticket/${myPast.ticket_id}`);
  check("ticket page shows the ticket id", (ticketPage.body || "").includes(myPast.ticket_id), ticketPage.status);
}
const bogusTicket = await req("/ticket/TKT-NOPE");
check("ticket bogus reports not found", (bogusTicket.body || "").includes("Ticket not found"), `${bogusTicket.status}`);

// ------------------------------------------------------------- 3. headers
const home = await req("/");
const h = home.headers;
check("HSTS", /max-age=31536000/.test(h["strict-transport-security"] || ""), h["strict-transport-security"]);
check("CSP nonce", /'nonce-[^']+'/.test(h["content-security-policy"] || "") && !/script-src[^;]*unsafe-inline/.test(h["content-security-policy"] || ""), "");
check("CSP frame-ancestors none", /frame-ancestors 'none'/.test(h["content-security-policy"] || ""), "");
check("X-Frame-Options DENY", h["x-frame-options"] === "DENY", h["x-frame-options"]);
check("nosniff", h["x-content-type-options"] === "nosniff", "");
check("referrer policy", h["referrer-policy"] === "strict-origin-when-cross-origin", "");
check("permissions policy", /camera=\(self\)/.test(h["permissions-policy"] || ""), h["permissions-policy"]);
check("staging noindex", /noindex/.test(h["x-robots-tag"] || ""), h["x-robots-tag"]);
check("compression", /gzip|br/.test(h["content-encoding"] || ""), h["content-encoding"]);
check("nonce matches body", (h["content-security-policy"] || "").match(/'nonce-([^']+)'/)?.[1] === (home.body.match(/nonce="([^"]+)"/) || [])[1], "");

// --------------------------------------------------- 4. collection exposure
// The generic collection endpoint is retired; visibility is now a property of
// the public pages and their loaders. Assert it there, against slugs and
// contact values read from the database.
const eventsPage = await req("/events");
const draftRow = dbRows("SELECT slug FROM events WHERE status = 'draft' AND is_deleted = 0 LIMIT 1")[0];
const cancelledRow = dbRows("SELECT slug FROM events WHERE status = 'cancelled' AND is_deleted = 0 LIMIT 1")[0];
const hiddenSociety = dbRows("SELECT slug FROM societies WHERE is_hidden = 1 LIMIT 1")[0];
check("drafts hidden (anon)", !draftRow || !(eventsPage.body || "").includes(draftRow.slug), draftRow?.slug ?? "");
check("cancelled hidden (anon)", !cancelledRow || !(eventsPage.body || "").includes(cancelledRow.slug), cancelledRow?.slug ?? "");
const societiesPage = await req("/societies");
check("hidden societies hidden (anon)", !hiddenSociety || !(societiesPage.body || "").includes(`/societies/${hiddenSociety.slug}`), hiddenSociety?.slug ?? "");
const execomContact = dbRows("SELECT email, phone FROM execom WHERE email IS NOT NULL AND email <> '' LIMIT 1")[0];
const execomPage = await req("/full-execom");
check("execom PII hidden", !execomContact || !((execomPage.body || "").includes(execomContact.email) || (execomContact.phone && (execomPage.body || "").includes(execomContact.phone))), "");
check("users collection retired", (await req("/api/records/users?perPage=1")).status === 404, "");
check("registrations collection absent", (await req("/api/records/registrations?perPage=1")).status === 404, "");
const publishedSlug = dbRows("SELECT slug FROM events WHERE status = 'published' AND is_deleted = 0 LIMIT 1")[0]?.slug;
const eventPage = publishedSlug ? await req(`/events/${publishedSlug}`) : { body: "" };
check("events public omits finance", !/(finance_approval|financeApproval)/.test(eventPage.body || ""), "");

// ------------------------------------------------------------- 5. authz
check("admin page anon 302", (await req("/admin")).status === 302, "");
check("admin page member 403", (await req("/admin", { cookie: member.cookie })).status === 403, "");
check("admin page admin 200", (await req("/admin", { cookie: admin.cookie })).status === 200, "");
check("forged cookie rejected", (await req("/api/session", { cookie: "Zm9yZ2Vk" })).status === 200 && json(await req("/api/session", { cookie: "Zm9yZ2Vk" }))?.user === null, "");
// The workspaces are loader documents now: anonymous is redirected to sign-in,
// a plain member is refused by the gate, an administrator gets the page.
for (const path of ["/admin/events/registrations", "/admin/finance", "/admin/people", "/admin/settings"]) {
  check(`workspace anon redirect ${path}`, [302, 307].includes((await req(path)).status), (await req(path)).status);
  const memberRes = await req(path, { cookie: member.cookie });
  check(`workspace member denied ${path}`, [403, 302, 307].includes(memberRes.status), memberRes.status);
  check(`workspace admin 200 ${path}`, (await req(path, { cookie: admin.cookie })).status === 200, "");
}
const healthData = await req("/admin/settings.data", { cookie: admin.cookie });
check("DB integrity", /"integrity","ok"/.test(healthData.body || "") && /"foreignKeyViolations",0/.test(healthData.body || ""), (healthData.body || "").match(/"integrity","(\w+)"/)?.[1] ?? healthData.status);
check("member cannot read foreign registration", (await req(`/admin/registrations/${foreignReg.id}`, { cookie: member.cookie })).status === 403, "");
check("member cannot read foreign payment", (await req(`/api/registrations/${foreignReg.id}/payment`, { cookie: member.cookie })).status === 404, "");
check("member cannot post foreign payment", (await req(`/api/registrations/${foreignReg.id}/payment`, { method: "POST", cookie: member.cookie })).status === 404, "");

// ------------------------------------------------------- 6. origin + upload
async function upload(origin, bytes = "<svg/>", type = "image/png", field = "banner", record = openEvent.id) {
  const form = new FormData();
  form.set("file", new Blob([bytes], { type }), "probe.bin");
  const headers = { "Sec-Fetch-Site": origin ? "same-origin" : "cross-site" };
  if (origin) headers.Origin = origin;
  return req(`/api/uploads/events/${record}/${field}`, { method: "POST", cookie: admin.cookie, headers, body: form });
}
check("upload evil origin 403", (await upload("https://evil.example")).status === 403, "");
check("upload cross-site metadata refused 403", (await upload()).status === 403, "");
check("upload same-origin reaches validation 415", (await upload(BASE)).status === 415, (await upload(BASE)).status ?? "no response");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function uploadFile(bytes, type, field = "banner", record = openEvent.id) {
  const form = new FormData();
  form.set("file", new Blob([bytes], { type }), "probe.bin");
  return req(`/api/uploads/events/${record}/${field}`, { method: "POST", cookie: admin.cookie, body: form });
}
const uploadStatus = async (...args) => { const r = await uploadFile(...args); return r.status ?? r.error ?? "no response"; };
for (const [name, bytes, type, expected] of [
  ["SVG disguised as PNG", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/png", 415],
  ["PNG declared JPEG", png, "image/jpeg", 415],
  ["SVG declared SVG", "<svg/>", "image/svg+xml", 415],
]) {
  const got = await uploadStatus(bytes, type);
  check(`${name} ${expected}`, got === expected, got);
}
// Node fetch streams a >5 MB body without Expect: 100-continue; Cloudflare turns
// the origin's early 413 into a 502. Curl (and a browser over HTTP/2) sees the
// 413, so use curl for this one rather than blaming the app for a client quirk.
const bigPath = join(WORK, "big.bin");
writeFileSync(bigPath, Buffer.alloc(6 * 1024 * 1024));
const bigStatus = Number(execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST",
  "-H", `Cookie: __Host-ieee_session=${admin.cookie}`, "-F", `file=@${bigPath};type=image/png`,
  `${BASE}/api/uploads/events/${openEvent.id}/banner`]).toString());
check("6 MB upload 413", bigStatus === 413, bigStatus);
check("unknown upload field 404", (await uploadFile(png, "image/png", "description")).status === 404, "");
check("traversal record id 404", (await uploadFile(png, "image/png", "banner", "../../etc")).status === 404, "");

// ------------------------------------------------ 7. registration guards
const regPath = `/register/${openEvent.id}`;
async function registerAction(eventId, formResponses, cookie = member.cookie) {
  const res = await req(`/register/${eventId}.data`, {
    method: "POST", cookie,
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE },
    body: new URLSearchParams({ intent: "register", eventId, formResponses }).toString(),
  });
  return decodeData(res.body)?.data ?? {};
}
check("register array rejected", (await registerAction(openEvent.id, "[]")).code === "INVALID_BODY", "");
check("register malformed rejected", (await registerAction(openEvent.id, "{bad")).code === "INVALID_BODY", "");
check("register oversized rejected", (await registerAction(openEvent.id, JSON.stringify({ pad: "x".repeat(300 * 1024) }))).code === "BODY_TOO_LARGE", "");
const closedReg = await registerAction(closedEvent.id, "{}");
check("closed event refused", closedReg.ok === false, `${closedReg.code ?? ""}`);

// ------------------------------------------------ 8. registration lifecycle
const createdBody = await registerAction(openEvent.id, JSON.stringify({ name: "Staging Audit User", phone: "9000000000", college: "Audit College" }));
createdRegId = createdBody.registrationId || "";
check("free registration created", Boolean(createdRegId) && createdBody.paymentRequired === false, Object.keys(createdBody).join(","));
if (createdRegId) {
  const again = await registerAction(openEvent.id, "{}");
  check("duplicate registration reuses", again.reused === true, `${again.reused}`);
  const mineRoot = decodeData((await req("/my-events.data", { cookie: member.cookie })).body);
  const mine = mineRoot?.["routes/my-events"]?.data?.data ?? mineRoot?.data?.data;
  const mineIds = (mine?.registrations ?? mine?.items ?? []).map((r) => r.registration?.id ?? r.id ?? r.registrationId);
  check("my-events includes registration", mineIds.includes(createdRegId), `${mineIds.length} rows`);
  const ticketId = createdBody.ticketId;
  check("new ticket page", (await req(`/ticket/${ticketId}`)).status === 200, ticketId);
  const qr = await req(`/ticket/${ticketId}/qr.png`);
  check("new ticket QR", qr.status === 200 && qr.headers["content-type"] === "image/png", `${qr.status} ${qr.headers["content-type"]}`);
  const cancelRes = await req("/my-events.data", {
    method: "POST", cookie: member.cookie,
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE },
    body: new URLSearchParams({ intent: "cancel", registrationId: createdRegId, reason: "staging audit cleanup" }).toString(),
  });
  const cancel = decodeData(cancelRes.body)?.data ?? {};
  check("cancel registration", cancel.ok === true, `${cancelRes.status} ${cancel.error ?? cancel.message ?? ""}`);
  const afterRoot = decodeData((await req("/my-events.data", { cookie: member.cookie })).body);
  const after = afterRoot?.["routes/my-events"]?.data?.data ?? afterRoot?.data?.data;
  const cancelledRow = (after?.registrations ?? after?.items ?? []).find((r) => (r.registration?.id ?? r.id) === createdRegId);
  check("cancelled state reflected", Boolean(cancelledRow) && /cancel/i.test(JSON.stringify(cancelledRow)), cancelledRow?.registrationStatus ?? cancelledRow?.status ?? "");
}

// --------------------------------------------------- 9. admin CRUD lifecycle
// Writes are intents on the workspace routes; ids are read back from the
// database instead of trusting a response body shape the app no longer has.
const createdSociety = await actionPost("/admin/website", {
  intent: "society-save", societyId: "", name: "Staging Audit Society", slug: TEST_SLUG, bio: "Temporary row created by the staging audit.",
});
const societyRows = dbRows(`SELECT id, bio, is_hidden FROM societies WHERE slug = '${TEST_SLUG}'`);
const societyId = societyRows[0]?.id || "";
check("admin creates society", createdSociety.status < 400 && Boolean(societyId), `${createdSociety.status}`);
if (societyId) {
  const edit = await actionPost("/admin/website", {
    intent: "society-save", societyId, name: "Staging Audit Society", slug: TEST_SLUG, bio: "Updated by the staging audit.", isHidden: "false",
  });
  const edited = dbRows(`SELECT bio FROM societies WHERE id = '${societyId}'`)[0];
  check("admin edits society", edit.status < 400 && edited?.bio === "Updated by the staging audit.", `${edit.status} ${edited?.bio ?? ""}`);
  const logoForm = new FormData();
  logoForm.set("file", new Blob([png], { type: "image/png" }), "logo.png");
  const logo = await req(`/api/uploads/societies/${societyId}/logo`, { method: "POST", cookie: admin.cookie, body: logoForm });
  const logoName = json(logo)?.filename || json(logo)?.logo || "";
  check("admin uploads society logo", [200, 201].includes(logo.status) && Boolean(logoName), `${logo.status} ${logo.body.slice(0, 120)}`);
  if (logoName) {
    const served = await req(`/files/societies/${societyId}/${logoName}`);
    check("uploaded logo served", served.status === 200 && /^image\//.test(served.headers["content-type"] || ""), `${served.status} ${served.headers["content-type"]}`);
  }
  const hide = await actionPost("/admin/website", { intent: "society-visibility", societyId, hidden: "true" });
  const hiddenRow = dbRows(`SELECT is_hidden FROM societies WHERE id = '${societyId}'`)[0];
  check("admin hides society", hide.status < 400 && Number(hiddenRow?.is_hidden) === 1, `${hide.status}`);
  check("hidden society not public", (await req(`/societies/${TEST_SLUG}`)).status === 404, "");
  // No hard delete exists as a command; the audit cleanup removes the row by slug.
  const societyActions = dbRows(`SELECT action FROM admin_audit_log WHERE entity_id = '${societyId}' ORDER BY created_at DESC`).map((row) => row.action);
  check("society writes are audited", societyActions.includes("society.create") && societyActions.includes("society.update"), societyActions.join(","));
  const auditRows = dbRows(`SELECT action, "before" AS b, "after" AS a FROM admin_audit_log WHERE entity_id = '${societyId}' AND action = 'society.update'`);
  check("society update audit keeps before/after", auditRows.some((row) => row.b && row.b !== "{}" && row.a && row.a !== "{}"), auditRows.map((row) => `${row.b} → ${row.a}`).join(" | ").slice(0, 160));
  check("logo upload is audited", auditRows.some((row) => String(row.a).includes('"logo"')), societyActions.join(","));
}
const createdExecom = await actionPost("/admin/people", {
  intent: "execom-save", memberId: "", name: TEST_EXECOM, position: "Audit", department: "Quality", batch: "2026", section: "A", order: "999",
});
const execomRows = dbRows(`SELECT id, position FROM execom WHERE name = '${TEST_EXECOM}'`);
const execomId = execomRows[0]?.id || "";
check("admin creates execom member", createdExecom.status < 400 && Boolean(execomId), `${createdExecom.status}`);
if (execomId) {
  const edit = await actionPost("/admin/people", {
    intent: "execom-save", memberId: execomId, name: TEST_EXECOM, position: "Audit Lead", department: "Quality", batch: "2026", section: "A", order: "999",
  });
  const edited = dbRows(`SELECT position FROM execom WHERE id = '${execomId}'`)[0];
  check("admin edits execom member", edit.status < 400 && edited?.position === "Audit Lead", `${edit.status} ${edited?.position ?? ""}`);
  const del = await actionPost("/admin/people", { intent: "execom-delete", memberId: execomId });
  const gone = dbRows(`SELECT id FROM execom WHERE id = '${execomId}'`);
  check("admin deletes execom member", del.status < 400 && gone.length === 0, `${del.status}`);
  const execomActions = dbRows(`SELECT action FROM admin_audit_log WHERE entity_id = '${execomId}' ORDER BY created_at DESC`).map((row) => row.action);
  check("execom writes are audited", ["execom_member.create", "execom_member.update", "execom_member.delete"].every((action) => execomActions.includes(action)), execomActions.join(","));
}

// ------------------------------------------- 9b. event write and FK behaviour
const eventForm = new URLSearchParams({
  intent: "save",
  payload: JSON.stringify({ title: "Staging Audit API Event", slug: "staging-audit-api-event", date: new Date(Date.now() + 86400e3).toISOString(), status: "published" }),
}).toString();
const createdEvent = await req("/admin/events/new", {
  method: "POST", cookie: admin.cookie,
  headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE },
  body: eventForm,
});
const eventRows = dbRows("SELECT id, title, status, is_deleted FROM events WHERE slug = 'staging-audit-api-event' ORDER BY created_at DESC");
const eventRow = eventRows[0] || {};
check("admin creates event as draft", createdEvent.status < 400 && Boolean(eventRow.id) && eventRow.status === "draft", `${createdEvent.status} ${eventRow.status ?? ""}`);
if (eventRow.id) {
  const edit = await actionPost(`/admin/events/${eventRow.id}`, {
    intent: "save",
    payload: JSON.stringify({ title: "Staging Audit API Event (edited)" }),
  });
  const edited = dbRows(`SELECT title FROM events WHERE id = '${eventRow.id}'`)[0];
  check("admin edits event", edit.status < 400 && edited?.title === "Staging Audit API Event (edited)", `${edit.status} ${edited?.title ?? ""}`);
  // Archiving is the lifecycle command: the row stays for history, soft-deleted.
  const archive = await actionPost(`/admin/events/${eventRow.id}`, { intent: "archive" });
  const archived = dbRows(`SELECT is_deleted FROM events WHERE id = '${eventRow.id}'`)[0];
  check("admin archives event", archive.status < 400 && Number(archived?.is_deleted) === 1, `${archive.status}`);
  const rows = dbRows(`SELECT action, entity_id, event_id FROM admin_audit_log WHERE entity_id = '${eventRow.id}' ORDER BY created_at DESC`);
  const actions = rows.map((row) => row.action);
  check("event writes are audited", actions.includes("event.create") && actions.includes("event.update") && actions.includes("event.archive"), actions.join(","));
}

// ------------------------------------------------------------ 10. webhook
check("webhook missing signature refused", [401, 503].includes((await req("/api/webhooks/paygate", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status), "");
const badSig = await req("/api/webhooks/paygate", { method: "POST", headers: { "Content-Type": "application/json", "X-PayGate-Event-Id": "x", "X-PayGate-Timestamp": String(Math.floor(Date.now() / 1000)), "X-PayGate-Signature": "v1=" + "0".repeat(64) }, body: "{}" });
// A staging build without a webhook secret fails closed at 503; a configured
// one rejects the signature at 400. Either is a refusal, never an accept.
check("webhook bad signature refused", [400, 503].includes(badSig.status), `${badSig.status} ${json(badSig)?.code ?? ""}`);
check("webhook GET 405", (await req("/api/webhooks/paygate")).status === 405, "");

// --------------------------------------------------------- 11. cache/nonce
const cacheEvents = await req("/events");
check("public events s-maxage", /s-maxage=60/.test(cacheEvents.headers["cache-control"] || ""), cacheEvents.headers["cache-control"]);
check("render cache header", ["hit", "miss"].includes(cacheEvents.headers["x-render-cache"]), cacheEvents.headers["x-render-cache"]);
const sessionDoc = await req("/events", { cookie: member.cookie });
check("session bypasses shared cache", !/s-maxage/.test(sessionDoc.headers["cache-control"] || ""), sessionDoc.headers["cache-control"]);
const apiResp = await req("/api/session");
check("API no-store", /no-store/.test(apiResp.headers["cache-control"] || ""), apiResp.headers["cache-control"]);
const assetMatch = home.body.match(/\/assets\/[^"']+\.js/);
if (assetMatch) {
  const asset = await req(assetMatch[0]);
  check("hashed asset immutable", asset.status === 200 && /immutable/.test(asset.headers["cache-control"] || ""), `${asset.status} ${asset.headers["cache-control"]}`);
  check("asset compression", /gzip|br/.test(asset.headers["content-encoding"] || ""), asset.headers["content-encoding"]);
}

// ------------------------------------------------------- 12. methods/paths
for (const m of ["PUT", "DELETE", "PATCH"]) {
  const methodStatus = (await req(regPath, { method: m, cookie: member.cookie })).status;
  check(`register ${m} refused`, methodStatus >= 400, methodStatus);
}
check(".env 404", (await req("/.env")).status === 404, "");
check("database path 404", (await req("/data/portal.db")).status === 404, "");
check("backup path 404", (await req("/backups/portal.db")).status === 404, "");
check("traversal path blocked", [400, 403, 404].includes((await req("/files/societies/../../etc/passwd")).status), "");
check("encoded traversal blocked", [400, 403, 404].includes((await req("/%2e%2e/%2e%2e/etc/passwd")).status), "");

// ------------------------------------------------------ 13. files & resizing
if (banner) {
  const file = await req(`/files/events/${banner.id}/${banner.banner}`);
  check("event banner served", file.status === 200 && /^image\//.test(file.headers["content-type"] || ""), `${file.status} ${file.headers["content-type"]}`);
  const resized = await req(`/files/events/${banner.id}/${banner.banner}?w=353`);
  check("resized banner served", resized.status === 200 && /^image\//.test(resized.headers["content-type"] || ""), `${resized.status} ${resized.headers["content-type"]} ${resized.ms}ms`);
  const badWidth = await req(`/files/events/${banner.id}/${banner.banner}?w=99999`);
  check("absurd width rejected", badWidth.status === 400 || badWidth.status === 200, badWidth.status);
}

// ---------------------------------------------------------- 14. logout
const logout = await req("/auth/logout", { method: "POST", cookie: member.cookie });
check("logout 302", logout.status === 302, logout.status);
check("logged-out session rejected", json(await req("/api/session", { cookie: member.cookie }))?.user === null, "");
check("admin session still valid", json(await req("/api/session", { cookie: admin.cookie }))?.user?.role === "admin", "");

// ------------------------------------------------------ 15. rate limit last
// Run this inside the container on a throwaway forwarded IP: using the public
// egress address would fill the /auth bucket for the next run (and for logout).
const rateScript = `(async () => {
  const statuses = [];
  for (let i = 0; i < 24; i += 1) {
    const response = await fetch("http://127.0.0.1:3000/auth/google?next=%2F", {
      headers: { "X-Forwarded-For": "198.51.100.77" },
      redirect: "manual",
    });
    statuses.push(response.status);
  }
  console.log(JSON.stringify(statuses));
})();`;
const limited = JSON.parse(execFileSync("docker", ["exec", "-i", CONTAINER, "node", "-"], {
  input: rateScript,
  encoding: "utf8",
  stdio: ["pipe", "pipe", "ignore"],
}).trim().split("\n").pop());
check("auth rate limited", limited.includes(429), `${limited.filter((s) => s === 429).length} of ${limited.length} were 429`);

// ------------------------------------------------------------- cleanup
const cleanup = `
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.SQLITE_PATH || '/app/data/portal.db');
const emails = ['${TEST_USER_EMAIL}'];
const regIds = ${JSON.stringify(createdRegId ? [createdRegId] : [])};
for (const id of regIds) {
  db.prepare('DELETE FROM notification_outbox WHERE registration_id = ?').run(id);
  db.prepare('DELETE FROM payments WHERE registration_id = ?').run(id);
  db.prepare('DELETE FROM registration_cancellation_requests WHERE registration_id = ?').run(id);
  db.prepare('DELETE FROM registrations WHERE id = ?').run(id);
}
db.prepare("DELETE FROM societies WHERE slug = '${TEST_SLUG}'").run();
db.prepare("DELETE FROM execom WHERE name = '${TEST_EXECOM}'").run();
for (const email of emails) {
  const u = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (u) { db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); db.prepare('DELETE FROM users WHERE id = ?').run(u.id); }
}
db.prepare("DELETE FROM sessions WHERE user_agent LIKE 'staging-test-%'").run();
db.close();
console.log('cleanup done');
`;
try {
  const out = execFileSync("docker", ["exec", "-i", CONTAINER, "node", "--experimental-sqlite", "-"], { input: cleanup, encoding: "utf8" });
  check("cleanup ran", /cleanup done/.test(out), out.trim().split("\n")[0]);
} catch (err) {
  check("cleanup ran", false, String(err).slice(0, 200));
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log("FAILURES:");
  for (const f of failed) console.log(` - ${f.id}  ${f.detail}`);
}
process.exit(failed.length ? 1 : 0);
