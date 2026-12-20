/**
 * The browser-suite seed: a deterministic synthetic database for Playwright.
 *
 * One dataset, one manifest
 * -------------------------
 * Every precondition a spec needs is a named row here. The seed also writes
 * `<dir>/fixtures.json` (the plaintext session tokens included) so a spec never
 * has to guess an id, read `/tmp/*.json`, or open the database. `prepare.mjs`
 * merges the runtime fields (base URL, provider origin) into the same file.
 *
 * The invariants that matter:
 *
 * - the schema comes from `sqlite/schema.sql` only, applied by `seed-core.mjs`
 *   exactly the way the app applies it;
 * - the file is named `browser*.sqlite` and lives in a run directory, so a
 *   typo cannot overwrite an application database;
 * - every date is derived from one frozen `now`, so "upcoming" stays upcoming;
 * - sessions store only the sha256 of the token, exactly like the app.
 *
 * Usage: `node tests/ci/seed-browser.mjs` (or via `tests/e2e/prepare.mjs`).
 */

import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PAYGATE_API_KEY, PAYGATE_WEBHOOK_SECRET } from "./fake-providers.mjs";
import {
  applySchema,
  assertSeedHealthy,
  isoFrom,
  openSeededDatabase,
  prepareDatabasePath,
  resolveDataDir,
  schemaPath,
} from "./seed-core.mjs";

const dataDir = resolveDataDir("E2E_DATA_DIR", "browser-suite-");
const dbPath = prepareDatabasePath(dataDir, "browser.sqlite", /^browser[^/\\]*\.sqlite$/, "browser");
const uploadsDir = join(dataDir, "uploads");
mkdirSync(uploadsDir, { recursive: true });

const port = Number(process.env.E2E_PORT || 3400);
const providerPort = Number(process.env.E2E_PROVIDER_PORT || 3311);
const baseURL = `http://127.0.0.1:${port}`;
const providerOrigin = `http://127.0.0.1:${providerPort}`;

const now = new Date();
const iso = (days = 0, minutes = 0) => isoFrom(now, days, minutes);

/** 10:00 IST on the calendar day `days` from now (UTC ISO text). */
function dayAtIst(days, hour = 10) {
  const ist = new Date(now.getTime() + days * 86_400_000 + 5.5 * 3_600_000);
  const date = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), hour - 5, hour >= 5 ? -30 : 30),
  );
  return date.toISOString();
}

const db = openSeededDatabase(dbPath);
const manifest = {
  dataset: "browser",
  generatedAt: now.toISOString(),
  baseURL,
  sqlitePath: dbPath,
  uploadsDir,
  providerOrigin,
  port,
  providerPort,
  paygate: {
    url: providerOrigin,
    apiKey: PAYGATE_API_KEY,
    webhookSecret: PAYGATE_WEBHOOK_SECRET,
    sandbox: "1",
    statusRead: "1",
  },
  users: {},
  sessions: {},
  societies: {},
  execom: {},
  events: {},
  coupons: {},
  registrations: {},
  waitlist: {},
  payments: {},
  certificates: {},
  personas: {},
  guidanceSlug: "",
  adminEmails: [],
};

try {
  applySchema(db, schemaPath());

  const insertUser = db.prepare(
    `INSERT INTO users (id, email, email_verified, name, display_name, google_sub, role, created_at, updated_at)
		 VALUES (?, ?, 1, ?, ?, NULL, ?, ?, ?)`,
  );
  const users = [
    ["e2e-user-admin", "e2e-admin@example.test", "E2E Admin", "E2E Admin", "admin"],
    ["e2e-user-admin2", "e2e-admin2@example.test", "E2E Second Admin", "E2E Second Admin", "admin"],
    ["e2e-user-member", "e2e-member@example.test", "E2E Member", "E2E Member", "user"],
    ["e2e-user-chair", "e2e-chair@example.test", "E2E Society Chair", "E2E Society Chair", "chair"],
    ["e2e-user-branch", "e2e-branch@example.test", "E2E Branch Organizer", "E2E Branch Organizer", "user"],
    ["e2e-user-finance", "e2e-finance@example.test", "E2E Event Finance", "E2E Event Finance", "user"],
    ["e2e-user-execom", "e2e-execom@example.test", "E2E Execom", "E2E Execom", "execom"],
    ["e2e-user-checkin", "e2e-checkin@example.test", "E2E Check-in Staff", "E2E Check-in Staff", "user"],
    ["e2e-user-content", "e2e-content@example.test", "E2E Content Editor", "E2E Content Editor", "user"],
    ["e2e-user-registration", "e2e-registration@example.test", "E2E Registration Desk", "E2E Registration Desk", "user"],
    ["e2e-user-attendee", "e2e-attendee@example.test", "E2E Attendee", "E2E Attendee", "user"],
    ["e2e-user-waitlist", "e2e-waitlist@example.test", "E2E Waitlist", "E2E Waitlist", "user"],
    ["e2e-user-refund", "e2e-refund@example.test", "E2E Refund", "E2E Refund", "user"],
    ["e2e-user-cert", "e2e-cert@example.test", "E2E Certificate Recipient", "E2E Certificate Recipient", "user"],
    ["e2e-user-payment", "e2e-payment@example.test", "E2E Pending Payer", "E2E Pending Payer", "user"],
  ];
  for (const [id, email, name, displayName, role] of users) {
    insertUser.run(id, email, name, displayName, role, iso(), iso());
    manifest.users[email.split("@")[0].replace("e2e-", "")] = { id, email, role };
    if (role === "admin") manifest.adminEmails.push(email);
  }

  db.prepare("UPDATE users SET google_sub='browser-'||id WHERE role='execom'").run();
  // One session per account. The row keeps only the sha256; the manifest carries
  // the plaintext, which is how `support/session.ts` can sign in without a DB.
  const insertSession = db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash)
		 VALUES (?, ?, ?, ?, ?, ?, 'browser-suite', NULL)`,
  );
  for (const [id, email] of users) {
    const token = `e2e-${id.replace("e2e-user-", "")}-${randomBytes(18).toString("base64url")}`;
    insertSession.run(
      `e2e-session-${id}`,
      createHash("sha256").update(token).digest("hex"),
      id,
      iso(),
      iso(30),
      iso(),
    );
    manifest.sessions[email] = token;
  }

  // A verified IEEE membership for the pricing persona. Member pricing is
  // driven by the admin verification record (`verifiedMembership`), not by the
  // membership-id box on the form, so the fixture has to be the audit row.
  db.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, note, before, after, entity_type, entity_id, outcome, created_at)
     VALUES (?, ?, 'user.ieee-membership', 'Seeded membership verification',
             '{"membershipId":null}', ?, 'user', 'e2e-user-member', 'success', ?)`,
  ).run(
    "e2e-audit-membership",
    "e2e-user-admin",
    JSON.stringify({
      membershipId: "E2E-MEMBER-1234",
      validThrough: new Date(now.getTime() + 365 * 86_400_000).toISOString().slice(0, 10),
      evidenceNote: "Seeded for the browser suite",
    }),
    iso(),
  );

  // -------------------------------------------------------------------------
  // Societies: four visible (the network needs > 3 nodes) and one hidden.
  // -------------------------------------------------------------------------
  // 17 profiles (the staging-scale case the short seed hid), including
  // hidden societies. Some carry real logo files on disk — hidden ones
  // included, so the admin asset route and the initials fallback are both
  // exercised; the rest have NULL logos and must render the fallback tile.
  const insertSociety = db.prepare(
    `INSERT INTO societies (id, name, slug, bio, logo, is_hidden, default_whatsapp_link, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  );
  const societies = [
    ["soc-ieee-sb", "IEEE Student Branch", "ieee-sb", "The branch that runs the programme.", 0, "ieee-sb", true],
    ["soc-wie", "Women in Engineering", "wie", "Women in Engineering affinity group.", 0, "wie", true],
    ["soc-sight", "SIGHT", "sight", "Special Interest Group on Humanitarian Technology.", 0, "sight", false],
    ["soc-ras", "Robotics & Automation", "ras", "Robotics and automation community.", 0, "ras", true],
    ["soc-sps", "Signal Processing Society", "sps", "Signal processing chapter.", 0, "sps", false],
    ["soc-cs", "Computer Society", "ieee-cs", "Computing, software and AI community.", 0, null, false],
    ["soc-pes", "Power & Energy Society", "ieee-pes", "Power systems and renewable energy.", 0, null, true],
    ["soc-comsoc", "Communications Society", "ieee-comsoc", "Networks and communications.", 0, null, false],
    ["soc-embs", "Engineering in Medicine Society", "ieee-embs", "Biomedical engineering.", 1, null, true],
    ["soc-cass", "Circuits & Systems Society", "ieee-cass", "Analog, digital and VLSI circuits.", 0, null, false],
    ["soc-yp", "Young Professionals", "ieee-yp", "Early-career engineers.", 1, null, false],
    ["soc-grss", "Geoscience & Remote Sensing Society", "ieee-grss", "Earth observation from space.", 0, null, false],
    ["soc-aess", "Aerospace & Electronic Systems Society", "ieee-aess", "Avionics and aerospace systems.", 0, null, true],
    ["soc-ies", "Industrial Electronics Society", "ieee-ies", "Industrial electronics and drives.", 0, null, false],
    ["soc-tim", "Instrumentation & Measurement Society", "ieee-tim", "Sensors and measurement science.", 0, null, false],
    ["soc-tems", "Technology & Engineering Management Society", "ieee-tems", "Leadership and management.", 1, null, false],
    ["soc-hidden", "Hidden Society", "hidden-society", "Must never appear in a public listing.", 1, "hidden-society", true],
  ];
  const seedPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGMQD9rznxLMMGrAqAGjBgwXAwDUKSQfacDKswAAAABJRU5ErkJggg==",
    "base64",
  );
  for (const [id, name, slug, bio, hidden, key, hasLogo] of societies) {
    const logo = hasLogo ? `${id}-logo.png` : null;
    if (logo) {
      const dir = join(uploadsDir, "societies", id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, logo), seedPng);
    }
    insertSociety.run(id, name, slug, bio, logo, hidden, iso(), iso());
    if (hidden === 0 && key) manifest.societies[key] = { id, name, slug };
  }
  // One recorded chair so the directory owner column has real data.
  db.prepare(`INSERT INTO society_chairs (society_id, user_id, sort_order) VALUES (?, ?, 0)`)
    .run("soc-ieee-sb", "e2e-user-chair");

  // -------------------------------------------------------------------------
  // Execom: unique names; one is the portfolio member `smoke.e2e.ts` names.
  // -------------------------------------------------------------------------
  const insertExecom = db.prepare(
    `INSERT INTO execom (id, name, position, society_id, section_id, sort_order, batch, department,
		                     section, email, phone, portfolio, linkedin, instagram, term, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const execom = [
    ["e2e-execom-1", "Portfolio Smoke Member", "Chairperson", "soc-ieee-sb", "core", 1, "2026", "CSE", "Core", "portfolio@example.test", "+91 90000 00001", "https://example.com/execom-portfolio", null, null, "2025-26"],
    ["e2e-execom-2", "Ananya Menon", "Vice Chairperson", "soc-ieee-sb", "core", 2, "2026", "ECE", "Core", "ananya@example.test", "+91 90000 00002", null, "https://www.linkedin.com/in/example", null, "2025-26"],
    ["e2e-execom-3", "Rahul Nair", "Secretary", "soc-ieee-sb", "core", 3, "2027", "EEE", "Core", "rahul@example.test", "+91 90000 00003", null, null, "https://www.instagram.com/example", "2025-26"],
    ["e2e-execom-4", "Sneha Thomas", "Treasurer", "soc-wie", "wie", 4, "2026", "CSE", "WIE", "sneha@example.test", "+91 90000 00004", null, null, null, "2025-26"],
  ];
  for (const row of execom) {
    insertExecom.run(...row, iso(), iso());
  }
  const portraitDir = join(uploadsDir, "execom", "e2e-execom-4");
  mkdirSync(portraitDir, { recursive: true });
  writeFileSync(join(portraitDir, "portrait.png"), seedPng);
  db.prepare("UPDATE execom SET photo = 'portrait.png' WHERE id = 'e2e-execom-4'").run();
  manifest.execom.portfolioSmokeMember = "Portfolio Smoke Member";

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  const insertEvent = db.prepare(
    `INSERT INTO events
		   (id, title, slug, description, date, end_date, timezone, venue, location_address, price,
		    base_fee_paise, society_id, status, max_capacity, registration_open, registration_start,
		    registration_deadline, registration_mode, check_in_enabled, contact_email, contact_phone,
		    registered_count, collect_ieee_member, ieee_member_discount_percent, eligible_semesters,
		    eligible_programmes, requirements, attendee_note, attendance_mode, allow_self_cancellation,
		    refund_request_until, refund_policy, waitlist_enabled, waitlist_offer_minutes,
		    attendance_qualification_locked, attendance_qualification_version,
		    attendance_qualification_locked_at, attendance_qualification_snapshot,
		    external_link, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, 'Asia/Kolkata', ?, 'Sahrdaya College of Engineering & Technology',
		         ?, ?, ?, ?, ?, ?, ?, ?, 'internal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const eventRows = [];
  function addEvent({ key, id, title, slug, date, endDate = date, venue, price = 0, status = "published",
    society = "soc-ieee-sb", maxCapacity = 60, registrationOpen = 1, deadline = 7, registeredCount = 0,
    checkIn = 0, collectMember = 0, discount = 0, semesters = null, programmes = null, requirements = null,
    attendeeNote = null, mode = "onsite", selfCancel = 0, refundUntil = null, refundPolicy = null,
    waitlist = 0, qualLocked = 0, qualVersion = 0, qualSnapshot = null, externalLink = null, timezoneNote = null }) {
    eventRows.push({ key, id, title, slug });
    insertEvent.run(
      id, title, slug, `<p>${timezoneNote ?? `Synthetic event ${title} used by the hermetic browser suite.`}</p>`,
      date, endDate, venue, price, price * 100, society, status, maxCapacity, registrationOpen,
      iso(-7), iso(deadline), checkIn, "events@example.test", "+91 480 200 0001", registeredCount,
      collectMember, discount, semesters ? JSON.stringify(semesters) : null,
      programmes ? JSON.stringify(programmes) : null, requirements ? JSON.stringify(requirements) : null,
      attendeeNote, mode, selfCancel, refundUntil, refundPolicy, waitlist, 60,
      qualLocked, qualVersion, qualLocked ? iso(-2) : null,
      qualSnapshot ? JSON.stringify(qualSnapshot) : null, externalLink, iso(), iso(),
    );
    manifest.events[key] = { id, slug, title };
  }

  addEvent({
    key: "guidance", id: "10000000-0000-4000-8000-000000000001", title: "E2E Programme Guidance Summit",
    slug: "e2e-programme-guidance", date: dayAtIst(14), venue: "E2E Seminar Hall",
    price: 200, society: "soc-ieee-sb", maxCapacity: 60, registeredCount: 0,
    collectMember: 1, discount: 20, semesters: ["S7"], programmes: ["CSE"],
    requirements: ["Bring a charged laptop", "Install VS Code beforehand"],
    attendeeNote: "Report to the lab 15 minutes early.",
    selfCancel: 1, refundUntil: iso(7), refundPolicy: "Full refund until seven days before the event.",
  });
  manifest.guidanceSlug = "e2e-programme-guidance";

  addEvent({
    key: "restricted", id: "10000000-0000-4000-8000-000000000002", title: "E2E Restricted Audience Workshop",
    slug: "e2e-restricted-audience", date: dayAtIst(16), venue: "E2E Electronics Lab",
    price: 200, society: "soc-ras", maxCapacity: 40,
    semesters: ["S6"], programmes: ["EEE"],
    requirements: ["Bring your lab record"],
  });

  addEvent({
    key: "paid", id: "10000000-0000-4000-8000-000000000003", title: "E2E Paid Workshop",
    slug: "e2e-paid-workshop", date: dayAtIst(21), venue: "E2E Innovation Centre",
    price: 500, society: "soc-ieee-sb", maxCapacity: 100, mode: "hybrid",
    selfCancel: 1, refundUntil: iso(7), refundPolicy: "Full refund until seven days before the event.",
    externalLink: "https://example.test/event-guide",
  });

  addEvent({
    key: "attendee", id: "10000000-0000-4000-8000-000000000004", title: "E2E Attendee Continuity Workshop",
    slug: "e2e-attendee-continuity", date: dayAtIst(9), venue: "E2E Online Studio",
    price: 0, society: "soc-wie", maxCapacity: 80, mode: "hybrid", checkIn: 1,
    requirements: ["Changed after publish"], attendeeNote: "The joining link is private to confirmed attendees.",
    externalLink: "https://example.test/event-guide",
  });

  addEvent({
    key: "completed", id: "10000000-0000-4000-8000-000000000005", title: "E2E Completed Archive Event",
    slug: "e2e-completed-archive", date: dayAtIst(-30), venue: "E2E Main Auditorium",
    price: 0, society: "soc-sight", status: "completed", maxCapacity: 120, registrationOpen: 0,
  });

  addEvent({
    key: "closed", id: "10000000-0000-4000-8000-000000000006", title: "E2E Settlement Closeout Event",
    slug: "e2e-closeout-settlement", date: dayAtIst(30), venue: "E2E Finance Office",
    price: 100, society: "soc-ieee-sb", maxCapacity: 50,
  });

  addEvent({
    key: "waitlist", id: "10000000-0000-4000-8000-000000000007", title: "E2E Full Waitlist Event",
    slug: "e2e-full-waitlist", date: dayAtIst(12), venue: "E2E Workshop Room",
    // One seat already taken, so the offered waitlist entry is a real reserved
    // place, but the event itself is not over capacity: the claim flow must be
    // reachable without fighting the separate "full" guard.
    price: 0, society: "soc-ras", maxCapacity: 2, registeredCount: 1, waitlist: 1,
  });

  addEvent({
    key: "attendance", id: "10000000-0000-4000-8000-000000000008", title: "E2E Attendance Session Event",
    slug: "e2e-attendance-sessions", date: dayAtIst(10), venue: "E2E Attendance Hall",
    price: 0, society: "soc-ieee-sb", maxCapacity: 80, checkIn: 1,
  });

  addEvent({
    key: "draft", id: "10000000-0000-4000-8000-000000000010", title: "E2E Draft Not Public",
    slug: "e2e-draft-not-public", date: dayAtIst(8), venue: "E2E Draft Room",
    price: 0, society: "soc-ieee-sb", status: "draft", maxCapacity: 20, registrationOpen: 0,
  });

  addEvent({
    key: "qualified", id: "10000000-0000-4000-8000-000000000009", title: "E2E Qualified Certificates Event",
    slug: "e2e-qualified-certificates", date: dayAtIst(-12), venue: "E2E Certificate Hall",
    price: 0, society: "soc-ieee-sb", status: "completed", maxCapacity: 80, checkIn: 1, registrationOpen: 0,
    qualLocked: 1, qualVersion: 2,
    qualSnapshot: { version: 2, requiredSessionCount: 1, sessions: ["e2e-session-required"] },
  });

  // -------------------------------------------------------------------------
  // Coupons on the paid event and the guidance event (member-price tie case).
  // -------------------------------------------------------------------------
  const insertCoupon = db.prepare(
    `INSERT INTO coupons (id, event_id, society_id, code, discount_percent, max_uses, used_count,
		                      is_active, description, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
  );
  const coupons = [
    ["e2e-coupon-off20", "10000000-0000-4000-8000-000000000003", "soc-ieee-sb", "E2EOFF20", 20, 100, "Twenty percent off the paid workshop"],
    ["e2e-coupon-free", "10000000-0000-4000-8000-000000000003", "soc-ieee-sb", "E2EFREE", 100, 100, "Complimentary seat"],
    ["e2e-coupon-tie", "10000000-0000-4000-8000-000000000001", "soc-ieee-sb", "E2ETIE", 0, 100, "IEEE member price"],
    ["e2e-coupon-better", "10000000-0000-4000-8000-000000000001", "soc-ieee-sb", "E2EBETTER30", 30, 100, "Thirty percent off"],
  ];
  for (const [id, eventId, societyId, code, percent, maxUses, description] of coupons) {
    insertCoupon.run(id, eventId, societyId, code, percent, maxUses, description, iso(), iso());
    manifest.coupons[code] = { id, code, percent };
  }

  // -------------------------------------------------------------------------
  // Registrations, tickets, payments and private links.
  // -------------------------------------------------------------------------
  const insertRegistration = db.prepare(
    `INSERT INTO registrations
		   (id, user_id, event_id, user_name, user_email, user_phone, payment_status, registration_status,
		    ticket_id, payment_data, registration_date, registration_source, base_fee_paise, discount_paise,
		    final_fee_paise, discount_source, programme_code, semester, ieee_member, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'self_service', ?, 0, ?, 'none', ?, ?, ?, ?, ?)`,
  );

  function addRegistration({ key, id, userId, email, name, eventId, payment = "paid", status = "confirmed",
    ticket = null, fee = 0, programme = null, semester = null }) {
    insertRegistration.run(
      id, userId, eventId, name, email, "9876543210", payment, status, ticket,
      JSON.stringify({ seeded: true }), iso(), fee, fee, programme, semester, 0, iso(), iso(),
    );
    manifest.registrations[key] = { id, userId, email, eventId, ticketId: ticket, status, payment };
  }

  addRegistration({
    key: "attendee", id: "e2e-reg-attendee", userId: "e2e-user-attendee",
    email: "e2e-attendee@example.test", name: "E2E Attendee",
    eventId: "10000000-0000-4000-8000-000000000004", ticket: "e2e-ticket-attendee-0001",
  });
  addRegistration({
    key: "waitlistOccupant", id: "e2e-reg-waitlist-occupant", userId: "e2e-user-member",
    email: "e2e-member@example.test", name: "E2E Member",
    eventId: "10000000-0000-4000-8000-000000000007", ticket: "e2e-ticket-waitlist-occupant",
  });
  addRegistration({
    key: "refund", id: "e2e-reg-refund", userId: "e2e-user-refund",
    email: "e2e-refund@example.test", name: "E2E Refund",
    eventId: "10000000-0000-4000-8000-000000000003", ticket: "e2e-ticket-refund-0001", fee: 50000,
    programme: "CSE", semester: "S6",
  });
  addRegistration({
    key: "closeoutPending", id: "e2e-reg-closeout-pending", userId: "e2e-user-finance",
    email: "e2e-finance@example.test", name: "E2E Pending",
    eventId: "10000000-0000-4000-8000-000000000006", payment: "pending", status: "pending", fee: 10000,
  });
  addRegistration({
    key: "cancelled", id: "e2e-reg-cancelled", userId: "e2e-user-waitlist",
    email: "e2e-waitlist@example.test", name: "E2E Cancelled Attendee",
    eventId: "10000000-0000-4000-8000-000000000003", payment: "refunded", status: "cancelled",
    ticket: "e2e-ticket-cancelled-0001", fee: 0,
  });
  // A pending PayGate session with a stored UPI intent, so the payment page can
  // render the exact payable amount without a live provider create.
  const paymentData = {
    provider: "paygate",
    paymentId: "pg_e2e_pending_session",
    providerStatus: "pending",
    requestedAmountPaise: 16000,
    payableAmountPaise: 16037,
    payableAmount: 160.37,
    upiUri: "upi://pay?pa=ieee@upi&pn=IEEE&am=160.37&tr=pg_e2e_pending_session",
    transactionNote: "PayGate pg_e2e_pending_session",
    expiresAt: iso(1),
    createdAt: iso(),
    lastSyncedAt: iso(),
    sessionUnverified: false,
  };
  db.prepare(
    `INSERT INTO registrations
		   (id, user_id, event_id, user_name, user_email, user_phone, payment_status, registration_status,
		    payment_data, registration_date, registration_source, base_fee_paise, discount_paise,
		    final_fee_paise, discount_source, programme_code, semester, ieee_member, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, '9876543210', 'pending', 'pending', ?, ?, 'self_service', 20000, 4000, 16000,
		         'ieee_member', 'CSE', 'S6', 1, ?, ?)`,
  ).run(
    "e2e-reg-pending-payment", "e2e-user-payment", "10000000-0000-4000-8000-000000000001",
    "E2E Pending Payer", "e2e-payment@example.test", JSON.stringify(paymentData), iso(), iso(), iso(),
  );
  manifest.registrations.pendingPayment = {
    id: "e2e-reg-pending-payment", userId: "e2e-user-payment", email: "e2e-payment@example.test",
    eventId: "10000000-0000-4000-8000-000000000001", ticketId: null, status: "pending", payment: "pending",
  };

  addRegistration({
    key: "completedCert", id: "e2e-reg-completed-cert", userId: "e2e-user-cert",
    email: "e2e-cert@example.test", name: "E2E Certificate Recipient",
    eventId: "10000000-0000-4000-8000-000000000005", payment: "not_required", status: "confirmed",
    ticket: "e2e-ticket-completed-cert", fee: 0,
  });

  addRegistration({
    key: "attendance", id: "e2e-reg-attendance", userId: "e2e-user-attendee",
    email: "e2e-attendee@example.test", name: "E2E Attendee",
    eventId: "10000000-0000-4000-8000-000000000008", payment: "not_required", fee: 0,
    ticket: "e2e-ticket-attendance-0001",
  });
  addRegistration({
    key: "qualifiedOne", id: "e2e-reg-qualified-1", userId: "e2e-user-member",
    email: "e2e-member@example.test", name: "E2E Member",
    eventId: "10000000-0000-4000-8000-000000000009", payment: "not_required", fee: 0,
  });
  addRegistration({
    key: "qualifiedTwo", id: "e2e-reg-qualified-2", userId: "e2e-user-cert",
    email: "e2e-cert@example.test", name: "E2E Certificate Recipient",
    eventId: "10000000-0000-4000-8000-000000000009", payment: "not_required", fee: 0,
  });

  const insertPrivateDetails = db.prepare(
    `INSERT INTO event_private_details (id, event_id, virtual_join_url, join_instructions, whatsapp_group_url, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insertPrivateDetails.run(
    "e2e-private-attendee", "10000000-0000-4000-8000-000000000004",
    "https://meet.example.test/ci-private-room",
    "The session starts on time. Keep this page open for the joining link.",
    "https://chat.whatsapp.com/ci-private-group", iso(), iso(),
  );
  insertPrivateDetails.run(
    "e2e-private-paid", "10000000-0000-4000-8000-000000000003", "https://meet.example.test/e2e-paid-room",
    null, "https://chat.whatsapp.com/e2e-paid-group", iso(), iso(),
  );

  // Waitlist: one offered seat for the waitlist persona, one waiting row behind it.
  db.prepare(
    `INSERT INTO event_waitlist
		   (id, event_id, user_id, status, active_key, joined_at, offered_at, offer_expires_at,
		    programme_code, semester, created_at, updated_at)
		 VALUES (?, ?, ?, 'offered', ?, ?, ?, ?, 'CSE', 'S6', ?, ?)`,
  ).run(
    "e2e-waitlist-offered", "10000000-0000-4000-8000-000000000007", "e2e-user-waitlist",
    "10000000-0000-4000-8000-000000000007:e2e-user-waitlist", iso(-2), iso(-1), iso(1), iso(), iso(),
  );
  db.prepare(
    `INSERT INTO event_waitlist
		   (id, event_id, user_id, status, active_key, joined_at, created_at, updated_at)
		 VALUES (?, ?, ?, 'waiting', ?, ?, ?, ?)`,
  ).run(
    "e2e-waitlist-waiting", "10000000-0000-4000-8000-000000000007", "e2e-user-cert",
    "10000000-0000-4000-8000-000000000007:e2e-user-cert", iso(-1), iso(), iso(),
  );
  manifest.waitlist.offered = { id: "e2e-waitlist-offered", eventId: "10000000-0000-4000-8000-000000000007", email: "e2e-waitlist@example.test" };

  // Payments: the refund registration is captured and inside its refund window;
  // the closeout event keeps a pending payment so archive stays blocked.
  db.prepare(
    `INSERT INTO payments
		   (id, registration_id, event_id, provider, provider_order_id, receipt, status, base_fee_paise,
		    discount_paise, final_fee_paise, collected_paise, confirmation_source, captured_at,
		    payment_method, created_at, updated_at)
		 VALUES (?, ?, ?, 'paygate', ?, ?, 'captured', 50000, 0, 50000, 50000, 'paygate', ?, 'upi', ?, ?)`,
  ).run("e2e-payment-refund", "e2e-reg-refund", "10000000-0000-4000-8000-000000000003", "e2e-order-refund", "e2e-receipt-refund", iso(-2), iso(-2), iso());
  db.prepare(
    `INSERT INTO payments
		   (id, registration_id, event_id, provider, provider_order_id, receipt, status, base_fee_paise,
		    discount_paise, final_fee_paise, collected_paise, confirmation_source, created_at, updated_at)
		 VALUES (?, ?, ?, 'paygate', ?, ?, 'pending', 10000, 0, 10000, 0, 'paygate', ?, ?)`,
  ).run("e2e-payment-closeout", "e2e-reg-closeout-pending", "10000000-0000-4000-8000-000000000006", "e2e-order-closeout", "e2e-receipt-closeout", iso(), iso());
  manifest.payments.refund = { id: "e2e-payment-refund", registrationId: "e2e-reg-refund" };

  db.prepare(
    `INSERT INTO event_sessions
		   (id, event_id, title, starts_at, ends_at, venue, sort_order, attendance_enabled,
		    check_in_enabled, required_for_certificate, attendance_weight, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, 0, 1, 1, 1, 100, ?, ?, ?)`,
  ).run(
    "e2e-session-required", "10000000-0000-4000-8000-000000000009", "E2E Required Session",
    iso(-12, 0), iso(-12, 120), "E2E Certificate Hall", "e2e-user-admin", iso(), iso(),
  );

  // -------------------------------------------------------------------------
  // Authorization assignments (workspace personas).
  // -------------------------------------------------------------------------
  const insertAssignment = db.prepare(
    `INSERT INTO organization_assignments
		   (id, user_id, role_code, title, scope_type, society_id, event_id, starts_at, active, source, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'manual', ?, ?, ?)`,
  );
  insertAssignment.run("e2e-assignment-chair", "e2e-user-chair", "organizer", "Society Chair", "society", "soc-ieee-sb", null, iso(-30), "e2e-user-admin", iso(), iso());
  insertAssignment.run("e2e-assignment-branch", "e2e-user-branch", "organizer", "Branch Organizer", "branch", null, null, iso(-30), "e2e-user-admin", iso(), iso());
  insertAssignment.run("e2e-assignment-finance", "e2e-user-finance", "finance", "Event Finance", "event", null, "10000000-0000-4000-8000-000000000008", iso(-30), "e2e-user-admin", iso(), iso());
  insertAssignment.run("e2e-assignment-checkin", "e2e-user-checkin", "checkin_staff", "Check-in Staff", "event", null, "10000000-0000-4000-8000-000000000008", iso(-30), "e2e-user-admin", iso(), iso());
  insertAssignment.run("e2e-assignment-registration", "e2e-user-registration", "registration_staff", "Registration Desk", "event", null, "10000000-0000-4000-8000-000000000008", iso(-30), "e2e-user-admin", iso(), iso());
  insertAssignment.run("e2e-assignment-content", "e2e-user-content", "content_editor", "Content Editor", "branch", null, null, iso(-30), "e2e-user-admin", iso(), iso());

  manifest.personas = {
    admin: "e2e-admin@example.test",
    admin2: "e2e-admin2@example.test",
    member: "e2e-member@example.test",
    chair: "e2e-chair@example.test",
    branch: "e2e-branch@example.test",
    finance: "e2e-finance@example.test",
    checkin: "e2e-checkin@example.test",
    registration: "e2e-registration@example.test",
    content: "e2e-content@example.test",
    attendee: "e2e-attendee@example.test",
    waitlist: "e2e-waitlist@example.test",
    refund: "e2e-refund@example.test",
    cert: "e2e-cert@example.test",
    payment: "e2e-payment@example.test",
  };

  // -------------------------------------------------------------------------
  // Certificates: one published branch template, one issued batch, three
  // verifiable credentials (active / revoked / superseded) and the base PNG.
  // -------------------------------------------------------------------------
  const templateId = "e2e-template-branch";
  const layout = {
    name: { x: 0.5, y: 0.3, maxWidth: 0.8, preferredFontSize: 96, minFontSize: 44, align: "center", color: "#111315", fontFamily: "noto-sans" },
    credentialId: { x: 0.5, y: 0.8, fontSize: 26, align: "center", color: "#111315" },
    qr: { enabled: true, x: 0.88, y: 0.8, size: 0.12 },
  };
  db.prepare(
    `INSERT INTO certificate_templates
		   (id, name, scope_type, certificate_type, version, status, render_base, canvas_width, canvas_height,
		    layout, content_hash, email_subject, created_by, published_by, published_at, created_at, updated_at)
		 VALUES (?, 'E2E Branch Participation', 'branch', 'participation', 1, 'published', 'base.png', 1600, 1131,
		         ?, 'e2e-template-content-hash', 'Your IEEE certificate', ?, ?, ?, ?, ?)`,
  ).run(templateId, JSON.stringify(layout), "e2e-user-admin", "e2e-user-admin", iso(-20), iso(), iso());

  // A deterministic solid canvas; no committed binary asset and no base64 blob.
  const sharp = (await import("sharp")).default;
  const templateDir = join(uploadsDir, "certificate_templates", templateId);
  mkdirSync(templateDir, { recursive: true });
  await sharp({ create: { width: 1600, height: 1131, channels: 3, background: "#f4f2ed" } })
    .png()
    .toFile(join(templateDir, "base.png"));

  // An event-scoped template for the qualification-locked event. The issuance
  // panel only appears once the event has a published template of its own.
  const qualifiedTemplateId = "e2e-template-qualified";
  db.prepare(
    `INSERT INTO certificate_templates
		   (id, name, scope_type, event_id, certificate_type, version, status, render_base, canvas_width, canvas_height,
		    layout, content_hash, email_subject, created_by, published_by, published_at, created_at, updated_at)
		 VALUES (?, 'E2E Qualified Participation', 'event', '10000000-0000-4000-8000-000000000009', 'participation', 1, 'published',
		         'base.png', 1600, 1131, ?, 'e2e-qualified-template-hash', 'Your IEEE certificate', ?, ?, ?, ?, ?)`,
  ).run(qualifiedTemplateId, JSON.stringify(layout), "e2e-user-admin", "e2e-user-admin", iso(-6), iso(), iso());
  const qualifiedTemplateDir = join(uploadsDir, "certificate_templates", qualifiedTemplateId);
  mkdirSync(qualifiedTemplateDir, { recursive: true });
  copyFileSync(join(templateDir, "base.png"), join(qualifiedTemplateDir, "base.png"));

  const batchId = "e2e-batch-participation";
  db.prepare(
    `INSERT INTO certificate_batches
		   (id, event_id, template_id, audience_type, status, recipient_count, issued_count, issued_by, issued_at,
		    idempotency_key, created_by, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000005', ?, 'selected', 'issued', 3, 3, ?, ?, ?, ?, ?, ?)`,
  ).run(batchId, templateId, "e2e-user-admin", iso(-20), "e2e-batch-key", "e2e-user-admin", iso(), iso());

  const insertVolunteer = db.prepare(
    `INSERT INTO event_volunteers (id, event_id, name, email, role, active, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000005', ?, ?, 'Volunteer', 1, ?, ?)`,
  );
  const insertCertificate = db.prepare(
    `INSERT INTO certificates
		   (id, event_id, volunteer_id, batch_id, template_id, certificate_type, credential_id, verification_token,
		    recipient_name_snapshot, recipient_email_snapshot, event_title_snapshot, issuer_name_snapshot, issued_at,
		    status, revoked_at, revocation_reason, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000005', ?, ?, ?, 'participation', ?, ?, ?, ?, 'E2E Completed Archive Event',
		         'IEEE Sahrdaya Student Branch', ?, ?, ?, ?, ?, ?)`,
  );
  const certificateSeeds = [
    ["active", "E2E Active Recipient", "e2e-active@example.test", "IEEESB-2026-PART-A1B2C3D4E5", "A".repeat(48), "active", null, null],
    ["revoked", "E2E Revoked Recipient", "e2e-revoked@example.test", "IEEESB-2026-PART-B2C3D4E5F6", "B".repeat(48), "revoked", iso(-1), "Superseded by a corrected record"],
    ["superseded", "E2E Superseded Recipient", "e2e-superseded@example.test", "IEEESB-2026-PART-C3D4E5F6A7", "C".repeat(48), "superseded", null, null],
  ];
  for (const [key, name, email, credentialId, token, status, revokedAt, reason] of certificateSeeds) {
    const volunteerId = `e2e-volunteer-${key}`;
    insertVolunteer.run(volunteerId, name, email, iso(), iso());
    insertCertificate.run(
      `e2e-certificate-${key}`, volunteerId, batchId, templateId, credentialId, token,
      name, email, iso(-20), status, revokedAt, reason, iso(), iso(),
    );
    manifest.certificates[key] = { token, credentialId, recipientName: name, eventTitle: "E2E Completed Archive Event", status };
  }

  // A registration-linked credential, so "My Events" can show an attendee's
  // own issued certificate (the three above are volunteer credentials).
  db.prepare(
    `INSERT INTO certificates
		   (id, event_id, registration_id, batch_id, template_id, certificate_type, credential_id, verification_token,
		    recipient_name_snapshot, recipient_email_snapshot, event_title_snapshot, issuer_name_snapshot, issued_at,
		    status, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000005', ?, ?, ?, 'participation', ?, ?, ?, ?, 'E2E Completed Archive Event',
		         'IEEE Sahrdaya Student Branch', ?, 'active', ?, ?)`,
  ).run(
    "e2e-certificate-my-events", "e2e-reg-completed-cert", batchId, templateId,
    "IEEESB-2026-PART-D4E5F6A7B8", "D".repeat(48),
    "E2E Certificate Recipient", "e2e-cert@example.test", iso(-20), iso(), iso(),
  );
  manifest.certificates.myEvents = {
    token: "D".repeat(48),
    credentialId: "IEEESB-2026-PART-D4E5F6A7B8",
    recipientName: "E2E Certificate Recipient",
    eventTitle: "E2E Completed Archive Event",
    status: "active",
  };

  // Two issued credentials on the qualification-locked event, so the closeout
  // and certificates tabs have a real count.
  db.prepare(
    `INSERT INTO certificate_batches
		   (id, event_id, template_id, audience_type, status, recipient_count, issued_count, issued_by, issued_at,
		    idempotency_key, created_by, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000009', ?, 'attendance_qualified', 'issued', 2, 2, ?, ?, ?, ?, ?, ?)`,
  ).run("e2e-batch-qualified", templateId, "e2e-user-admin", iso(-5), "e2e-batch-qualified-key", "e2e-user-admin", iso(), iso());
  const insertQualifiedCertificate = db.prepare(
    `INSERT INTO certificates
		   (id, event_id, registration_id, batch_id, template_id, certificate_type, credential_id, verification_token,
		    recipient_name_snapshot, recipient_email_snapshot, event_title_snapshot, issuer_name_snapshot, issued_at,
		    status, created_at, updated_at)
		 VALUES (?, '10000000-0000-4000-8000-000000000009', ?, 'e2e-batch-qualified', ?, 'participation', ?, ?, ?, ?, ?, 'IEEE Sahrdaya Student Branch', ?, 'active', ?, ?)`,
  );
  insertQualifiedCertificate.run(
    "e2e-certificate-qualified-1", "e2e-reg-qualified-1", templateId,
    "IEEESB-2026-PART-E5F6A7B8C9", "E".repeat(48), "E2E Member", "e2e-member@example.test",
    "E2E Qualified Certificates Event", iso(-5), iso(), iso(),
  );
  insertQualifiedCertificate.run(
    "e2e-certificate-qualified-2", "e2e-reg-qualified-2", templateId,
    "IEEESB-2026-PART-F6A7B8C9D0", "F".repeat(48), "E2E Certificate Recipient", "e2e-cert@example.test",
    "E2E Qualified Certificates Event", iso(-5), iso(), iso(),
  );

  // -------------------------------------------------------------------------
  // One queued ticket notification. `MAIL_DELIVERY_MODE=disabled` turns a pass
  // into `stubbed`, so an outbox assertion never sends mail.
  // -------------------------------------------------------------------------
  db.prepare(
    `INSERT INTO notification_outbox
		   (id, registration_id, event_id, kind, status, recipient, dedupe_key, attempts, next_attempt_at, created_at, updated_at)
		 VALUES (?, ?, ?, 'ticket', 'pending', ?, ?, 0, ?, ?, ?)`,
  ).run(
    "e2e-outbox-ticket", "e2e-reg-attendee", "10000000-0000-4000-8000-000000000004",
    "e2e-attendee@example.test", "ticket:e2e-reg-attendee", iso(), iso(), iso(),
  );

  assertSeedHealthy(db);

  // Optional visual fixtures only. Never change the data used by the contract lane.
  if (process.env.DESK_REVIEW === "1") {
    db.exec(`
      UPDATE users SET display_name='Anjali Thomas', name='Anjali Thomas' WHERE id='e2e-user-admin';
      UPDATE events SET title=replace(title,'E2E ',''),
        registered_count=(SELECT count(*) FROM registrations r WHERE r.event_id=events.id AND r.registration_status='confirmed');
    `);
    if (process.env.DESK_EMPTY === "1") {
      db.exec("UPDATE events SET is_deleted=1; UPDATE notification_outbox SET status='sent';");
    } else {
      db.exec(`
        UPDATE payments SET manual_review=1, review_reason='Check the captured amount against the receipt' WHERE id=(SELECT id FROM payments LIMIT 1);
        UPDATE notification_outbox SET status='failed',attempts=8;
        UPDATE registrations SET ticket_id=NULL WHERE id=(SELECT id FROM registrations WHERE payment_status='paid' LIMIT 1);
      `);
    }
  }
} finally {
  db.close();
}

const fixturesPath = join(dataDir, "fixtures.json");
writeFileSync(fixturesPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`browser database: ${dbPath}`);
console.log(`E2E_SQLITE_PATH=${dbPath}`);
console.log(`E2E_FIXTURES=${fixturesPath}`);
