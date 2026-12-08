/**
 * Assert the seeded database exists before the app starts.
 *
 * The app's `db.server.ts` creates `SQLITE_PATH` when it is missing (mkdir +
 * `new Database(...)`), which is right for a fresh deployment and wrong for a
 * test lane: a startup against an absent database would come up healthy and
 * serve an empty site, and every "public page renders" assertion would fail for
 * the wrong reason — or, worse, a looser gate would pass. This check runs after
 * the seed and before the app, so a missing database is reported as exactly
 * that.
 *
 * Usage:
 *   node tests/ci/assert-seeded.mjs <database path>
 *   node tests/ci/assert-seeded.mjs --dataset=browser <database path>
 *
 * The default dataset is the release gate, so existing callers are unchanged.
 */

import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const datasetArg = args.find((arg) => arg.startsWith("--dataset="));
const dataset = datasetArg ? datasetArg.slice("--dataset=".length) : "release-gate";
const dbPath = args.find((arg) => !arg.startsWith("--")) || process.env.RELEASE_GATE_SQLITE_PATH || "";

if (!dbPath) {
  console.error("assert-seeded: no database path given");
  process.exit(1);
}
if (!existsSync(dbPath)) {
  console.error(
    `assert-seeded: ${dbPath} does not exist. The seed must run before the app starts; ` +
      "the app would otherwise create an empty database and report healthy.",
  );
  process.exit(1);
}

const MARKERS = {
  "release-gate": {
    admin: "SELECT COUNT(*) AS n FROM users WHERE email = 'ci-admin@example.test'",
    member: "SELECT COUNT(*) AS n FROM users WHERE email = 'ci-member@example.test'",
    society: "SELECT COUNT(*) AS n FROM societies WHERE id = 'ci-society'",
    publishedEvent: "SELECT COUNT(*) AS n FROM events WHERE id = 'ci-event-published'",
    draftEvent: "SELECT COUNT(*) AS n FROM events WHERE id = 'ci-event-draft'",
  },
  browser: {
    admin: "SELECT COUNT(*) AS n FROM users WHERE email = 'e2e-admin@example.test'",
    member: "SELECT COUNT(*) AS n FROM users WHERE email = 'e2e-member@example.test'",
    chair: "SELECT COUNT(*) AS n FROM users WHERE email = 'e2e-chair@example.test'",
    visibleSocieties: "SELECT COUNT(*) AS n FROM societies WHERE is_hidden = 0",
    execom: "SELECT COUNT(*) AS n FROM execom",
    publishedEvents: "SELECT COUNT(*) AS n FROM events WHERE status = 'published'",
    attendanceEvent: "SELECT COUNT(*) AS n FROM events WHERE id = '10000000-0000-4000-8000-000000000008'",
    coupons: "SELECT COUNT(*) AS n FROM coupons",
    sessions: "SELECT COUNT(*) AS n FROM sessions",
    registrations: "SELECT COUNT(*) AS n FROM registrations",
    certificates: "SELECT COUNT(*) AS n FROM certificates",
    assignments: "SELECT COUNT(*) AS n FROM organization_assignments WHERE active = 1",
  },
};

const markers = MARKERS[dataset];
if (!markers) {
  console.error(`assert-seeded: unknown dataset ${JSON.stringify(dataset)}`);
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true });
try {
  const version = db.pragma("user_version", { simple: true });
  if (Number(version) < 2) {
    console.error(`assert-seeded: ${dbPath} has schema user_version ${version}, expected >= 2`);
    process.exit(1);
  }
  for (const [name, sql] of Object.entries(markers)) {
    const count = db.prepare(sql).get()?.n;
    if (!count) {
      console.error(`assert-seeded: ${dbPath} is missing the ${dataset} ${name} marker; re-run the seed`);
      process.exit(1);
    }
  }
  console.log(`assert-seeded: ok (${dataset}, ${dbPath}, user_version ${version})`);
} finally {
  db.close();
}
