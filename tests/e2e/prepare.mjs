/**
 * Prepare a hermetic browser-suite run directory.
 *
 * Runs *before* Playwright, deliberately not inside `globalSetup`: Playwright
 * starts `webServer` before global setup in current versions, so the server's
 * environment has to be knowable at config load time. This script:
 *
 *   1. creates a fresh run directory (default `tests/e2e/tmp/run-current`,
 *      overridable with `E2E_DATA_DIR`);
 *   2. seeds `browser.sqlite` from `sqlite/schema.sql` and writes
 *      `fixtures.json`;
 *   3. refuses to continue unless `assert-seeded.mjs --dataset=browser` passes;
 *   4. builds the app when `build/server/index.js` is missing.
 *
 * Nothing here reads an environment file, a backup or a production volume.
 *
 * Usage: `node tests/e2e/prepare.mjs`
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const runDir = resolve(root, process.env.E2E_DATA_DIR || "tests/e2e/tmp/run-current");
const port = Number(process.env.E2E_PORT || 3400);
const providerPort = Number(process.env.E2E_PROVIDER_PORT || 3311);

function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited ${result.status ?? result.signal}`);
  }
}

if (process.env.E2E_KEEP !== "1") rmSync(runDir, { recursive: true, force: true });
mkdirSync(runDir, { recursive: true });

console.log(`[prepare] run directory: ${runDir}`);
run(process.execPath, ["tests/ci/seed-browser.mjs"], {
  E2E_DATA_DIR: runDir,
  E2E_PORT: String(port),
  E2E_PROVIDER_PORT: String(providerPort),
});

const dbPath = join(runDir, "browser.sqlite");
run(process.execPath, ["tests/ci/assert-seeded.mjs", "--dataset=browser", dbPath]);

const buildEntry = join(root, "build/server/index.js");
if (!existsSync(buildEntry) && process.env.E2E_SKIP_BUILD !== "1") {
  console.log("[prepare] build/server/index.js is missing; building the app once");
  run(process.execPath, ["node_modules/@react-router/dev/bin.js", "build"]);
}

if (!existsSync(join(runDir, "fixtures.json"))) {
  throw new Error(`[prepare] the seed did not write ${join(runDir, "fixtures.json")}`);
}

console.log("[prepare] ready. To run Playwright by hand:");
console.log(
  `  E2E_DATA_DIR=${runDir} npx playwright test`,
);
