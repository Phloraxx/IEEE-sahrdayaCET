<div align="center">
  <img width="760" alt="IEEE Sahrdaya Student Branch" src="./public/og.png" />
  <h1>IEEE Sahrdaya Student Branch</h1>
  <p>The branch website and platform for events, registrations, attendance, and certificates.</p>
  <p>
    <a href="https://ieeesahrdaya.com">Visit the site</a> ·
    <a href="./docs/README.md">Documentation</a> ·
    <a href="./CONTRIBUTING.md">Contributing</a> ·
    <a href="./SECURITY.md">Security</a>
  </p>
  <a href="https://github.com/Phloraxx/IEEE-sahrdayaCET/actions/workflows/ci.yml">
    <img alt="CI status for main" src="https://github.com/Phloraxx/IEEE-sahrdayaCET/actions/workflows/ci.yml/badge.svg?branch=main" />
  </a>
  <a href="https://github.com/Phloraxx/IEEE-sahrdayaCET/actions/workflows/production-health.yml">
    <img alt="Production health status for main" src="https://github.com/Phloraxx/IEEE-sahrdayaCET/actions/workflows/production-health.yml/badge.svg?branch=main" />
  </a>
</div>

## About

IEEE Sahrdaya members use the site to discover programmes, register, and access
tickets and certificates. Branch staff use the same application to publish
events, manage attendance, reconcile payments, and issue credentials.

React Router 7 server-renders the public site and serves the API from the same
Node process. SQLite stores application records; an uploads directory stores
media and documents. See the [architecture](./docs/architecture.md) for data
ownership and the [security model](./docs/security-architecture.md) for access rules.

## Run locally

Use **Bun 1.4.5** and **Node.js 22**. A local database is created on first use.
Repository history is large (~340 MB, mostly media): for a quick look use a
shallow clone (`git clone --depth 1 ...`); take a full clone only if you need
history or blame.

```bash
cp .env.example .env.local
```

In `.env.local`, set `DEPLOY_ENV=development`,
use `http://localhost:3000` for `SITE_URL`, `APP_URL`, and `ALLOWED_ORIGINS`, and
generate a local `APP_SECRET` with `openssl rand -base64 48`. Set
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to local placeholders for public-page
work, or use a dedicated Google OAuth client with
`http://localhost:3000/auth/google/callback` when testing sign-in. Keep live
payment and mail integrations disabled locally.

```bash
bun install --frozen-lockfile
bun run dev
```

Open [localhost:3000](http://localhost:3000).

## Checks

```bash
export CERTIFICATE_FONT_DIR="$PWD/tests/fixtures/fonts"
bun run lint
bun run typecheck
bun run check:docs
bun run check:runtime-syntax
bun run test
bun run test:integration
```

For the compiled HTTP and Chromium release checks, install the browser with
`bunx playwright install chromium` and run `bun run test:release-gate`. This
uses a synthetic SQLite database and does not require live credentials.

## Project guides

- [Contributing](./CONTRIBUTING.md) — branches, local checks, and pull requests
- [Architecture](./docs/architecture.md) — routing, storage, and application boundaries
- [Design](./docs/design.md) — public and admin interface conventions
- [Deployment](./docs/deployment.md) and [release checklist](./docs/release-checklist.md) — staging, production, and recovery
- [Contributor contract](./AGENTS.md) — invariants and where to make changes

## Credits

- The home-page figure counters use the AnimatedCounter component from
  [Rare UI](https://rareui.com) (MIT with Commons Clause), vendored at
  `src/components/ui/animated-counter.tsx`.

## License

© 2025–2026 IEEE Sahrdaya Student Branch. All rights reserved.
The current source is published for review under the [proprietary license](./LICENSE).
Third-party components retain their own licenses.
