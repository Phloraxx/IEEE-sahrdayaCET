/**
 * Browser-suite global setup.
 *
 * Starts the loopback fake Google/PayGate provider on the fixed port the
 * manifest advertises, then returns a teardown that closes it and removes the
 * run directory (unless `E2E_KEEP=1`). The app's `webServer` was given the same
 * origin by `playwright.config.ts`, so no test has to discover it.
 *
 * `prepare.mjs` must have run first: the manifest is the input.
 */

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { startFakeProviders } from "../ci/fake-providers.mjs";

const root = resolve(import.meta.dirname, "../..");

export default async function globalSetup() {
  const runDir = resolve(root, process.env.E2E_DATA_DIR || "tests/e2e/tmp/run-current");
  const fixturesPath = join(runDir, "fixtures.json");
  if (!existsSync(fixturesPath)) {
    throw new Error(
      `No fixture manifest at ${fixturesPath}. Run \`node tests/e2e/prepare.mjs\` first; ` +
        "the browser suite refuses to start against an unseeded database.",
    );
  }
  const manifest = JSON.parse(readFileSync(fixturesPath, "utf8"));
  const provider = await startFakeProviders({ port: Number(manifest.providerPort) });
  if (provider.origin !== manifest.providerOrigin) {
    await provider.close();
    throw new Error(
      `fake provider started on ${provider.origin} but the manifest advertises ${manifest.providerOrigin}`,
    );
  }
  console.log(`[e2e] fake Google/PayGate provider on ${provider.origin}`);

  return async () => {
    await provider.close();
    if (process.env.E2E_KEEP !== "1") rmSync(runDir, { recursive: true, force: true });
  };
}
