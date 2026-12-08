import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * The full browser suite.
 *
 * Hermetic by construction, not by convention:
 *
 * - `tests/e2e/prepare.mjs` seeds a fresh SQLite database from
 *   `sqlite/schema.sql` and writes `fixtures.json`; the run directory is
 *   replaced every run, so nothing from an earlier `/tmp` file can leak in;
 * - the compiled app is started here with every value it needs passed in the
 *   environment, so no untracked `.env` is required and no database outside the
 *   run directory can be opened;
 * - `reuseExistingServer` is always false: a process already listening on the
 *   port is a reason to fail, not to borrow it;
 * - a remote `PLAYWRIGHT_BASE_URL` is refused unless `E2E_ALLOW_REMOTE=1`.
 *   The old helper advertised pointing the suite at staging; that is not
 *   hermetic and every result would be un-attributable.
 *
 * One worker on purpose. The specs mutate (create drafts, registrations,
 * sessions) and the app owns a single SQLite file with one `webServer`; a second
 * worker would be a race generator, not a speed-up. Parallelism needs one app
 * per worker and is a lane decision, not a config tweak.
 */

const root = process.cwd()
const runDir = process.env.E2E_DATA_DIR || join(root, 'tests/e2e/tmp/run-current')
const fixturesPath = join(runDir, 'fixtures.json')
const remote = process.env.PLAYWRIGHT_BASE_URL

if (remote && process.env.E2E_ALLOW_REMOTE !== '1') {
  throw new Error(
    `Refusing PLAYWRIGHT_BASE_URL=${remote}: this suite is hermetic and may only run against its own server. ` +
      'Set E2E_ALLOW_REMOTE=1 only if you deliberately mean to test a deployed origin.',
  )
}

interface Manifest {
  baseURL: string
  sqlitePath: string
  uploadsDir: string
  providerOrigin: string
  port: number
  paygate: { url: string; apiKey: string; webhookSecret: string; sandbox: string; statusRead: string }
}

const manifest: Manifest | null = existsSync(fixturesPath)
  ? (JSON.parse(readFileSync(fixturesPath, 'utf8')) as Manifest)
  : null

if (!manifest && !remote) {
  throw new Error(
    `No fixture manifest at ${fixturesPath}. Run \`node tests/e2e/prepare.mjs\` before \`playwright test\` ` +
      '(the `test:e2e` script does both). Without it the app would start on an empty database and report healthy.',
  )
}

const port = Number(process.env.PLAYWRIGHT_PORT || manifest?.port || 3400)
const origin = remote || `http://127.0.0.1:${port}`
const baseURL = origin

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.ts',
  testIgnore: '**/release-gate-*.e2e.ts',
  globalSetup: './tests/e2e/global-setup.mjs',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  failOnFlakyTests: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  // Admin flows chain several client fetches; 15 s is the gate's budget and it
  // has proven sufficient for the same pages.
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: remote
    ? undefined
    : {
        // The compiled app, not the dev server: this is what deploys, and it
        // does not need Vite's `.env` loading. Node, not Bun: the host Bun
        // crashes on this better-sqlite3 NAPI build.
        command:
          'node --import ./tests/ci/release-gate-preload.mjs ./node_modules/@react-router/serve/bin.js ./build/server/index.js',
        url: `${origin}/healthz`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          NODE_ENV: 'production',
          DEPLOY_ENV: 'test',
          PORT: String(port),
          SITE_URL: origin,
          APP_URL: origin,
          ALLOWED_ORIGINS: origin,
          SQLITE_PATH: manifest!.sqlitePath,
          UPLOADS_DIR: manifest!.uploadsDir,
          DB_PREPARE_ON_BOOT: '1',
          APP_SECRET: 'e2e-app-secret-0123456789abcdef0123456789abcdef',
          GOOGLE_CLIENT_ID: 'e2e.apps.example.test',
          GOOGLE_CLIENT_SECRET: 'e2e-not-a-real-secret',
          RELEASE_GATE_PROVIDER_ORIGIN: manifest!.providerOrigin,
          CERTIFICATE_RENDER_CAPABILITY_KEY: 'e2e-cert-render-capability-key-0123456789',
          CERTIFICATE_FONT_DIR: join(root, 'tests/fixtures/fonts'),
          MAIL_DELIVERY_MODE: 'disabled',
          JOBS_ENABLED: '0',
          RENDER_CACHE_TTL_SECONDS: '0',
          PAYGATE_URL: manifest!.paygate.url,
          PAYGATE_API_KEY: manifest!.paygate.apiKey,
          PAYGATE_WEBHOOK_SECRET: manifest!.paygate.webhookSecret,
          PAYGATE_SANDBOX: manifest!.paygate.sandbox,
          PAYGATE_STATUS_READ: manifest!.paygate.statusRead,
        },
      },
})
