/**
 * The browser lanes.
 *
 *   node tests/ci/browser-lane.mjs --lane=contract   # required, every PR
 *   node tests/ci/browser-lane.mjs --lane=extended   # scheduled / pre-production
 *   node tests/ci/browser-lane.mjs --lane=all        # local, everything
 *
 * The lane is a list of spec files, never a remote origin. This script owns the
 * ordering the suite needs: seed a fresh database, assert it, then start
 * Playwright (whose config starts the compiled app and the fake providers).
 *
 * Safety mirrors `release-gate.mjs`: loopback only, a temporary data directory,
 * and a hard refusal to point at `PLAYWRIGHT_BASE_URL` unless the caller says
 * `E2E_ALLOW_REMOTE=1`.
 */

import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");

const LANES = {
  // Fast, deterministic, and every failure is attributable to this checkout.
  // Stays under the 10-minute required budget; the full run is ~3 minutes.
  contract: [
    "admin-gate.e2e.ts",
    "admin-desk.e2e.ts",
    "admin-pages.e2e.ts",
    "admin-writes.e2e.ts",
    "attendance-qualification.e2e.ts",
    "attendance-v2.e2e.ts",
    "auth-session.e2e.ts",
    "certificate-registry.e2e.ts",
    "certificate-verification.e2e.ts",
    "collection-policy.e2e.ts",
    "coupon-redemption.e2e.ts",
    "event-audience.e2e.ts",
    "event-detail-programme.e2e.ts",
    "event-setup-flow.e2e.ts",
    "execom-directory.e2e.ts",
    "member-pricing.e2e.ts",
    "mobile-navbar.e2e.ts",
    "my-events.e2e.ts",
    "payment-page.e2e.ts",
    "registration-body.e2e.ts",
    "seo.e2e.ts",
    "smoke.e2e.ts",
    "societies-directory.e2e.ts",
    "society-detail-profile.e2e.ts",
    "ticket-lifecycle.e2e.ts",
    "upload-validation.e2e.ts",
    "verification-event-polish.e2e.ts",
    "workspace-personas.e2e.ts",
    "workspace-scope.e2e.ts",
  ],
  // Motion, visual storytelling and viewport sweeps: deterministic, but they
  // assert timing/paint behaviour and are not worth a PR's critical path.
  extended: [
    "flagship-stories.e2e.ts",
    "home-first-paint.e2e.ts",
    "home-narrative.e2e.ts",
    "public-audit-polish.e2e.ts",
    "public-discovery.e2e.ts",
    "public-reduced-motion.e2e.ts",
    "society-discovery-polish.e2e.ts",
    "support-navigation-polish.e2e.ts",
    // Expected-to-fail until the app defect named in each spec is fixed.
    "certificate-editor-real-interactions.e2e.ts",
    "certificate-template-studio.e2e.ts",
    "event-closeout.e2e.ts",
  ],
};
LANES.all = [...LANES.contract, ...LANES.extended];

function argValue(name, fallback) {
  const match = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : fallback;
}

const lane = argValue("lane", "contract");
const files = LANES[lane];
if (!files) {
  console.error(`browser-lane: unknown lane ${JSON.stringify(lane)} (use contract, extended or all)`);
  process.exit(1);
}

if (process.env.PLAYWRIGHT_BASE_URL && process.env.E2E_ALLOW_REMOTE !== "1") {
  console.error(
    `browser-lane: refusing PLAYWRIGHT_BASE_URL=${process.env.PLAYWRIGHT_BASE_URL}. ` +
      "This lane is hermetic; set E2E_ALLOW_REMOTE=1 only for a deliberate remote run.",
  );
  process.exit(1);
}

const runDir = process.env.E2E_DATA_DIR || join(root, "tests/e2e/tmp/run-current");

function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(`[browser-lane] lane=${lane} files=${files.length} runDir=${runDir}`);
run(process.execPath, ["tests/e2e/prepare.mjs"], {
  E2E_DATA_DIR: runDir,
  // CI built the app in an earlier step; locally the prepare step builds once.
  E2E_SKIP_BUILD: process.env.E2E_SKIP_BUILD || "",
});

run(
  join(root, "node_modules/.bin/playwright"),
  ["test", ...files.map((file) => `tests/e2e/${file}`)],
  { E2E_DATA_DIR: runDir, PLAYWRIGHT_BASE_URL: "" },
);
