# Certificate Platform — Production Runbook

This runbook prepares the certificate platform for production without issuing a real credential. Real workshop issuance is a separate operator decision.

## Release boundaries

- `dev`/staging is the acceptance environment.
- `main`/production must not move until the exact release candidate has passed CI and staging acceptance.
- Do not issue or send real certificates as part of the application deployment itself.
- Back up the production database (`portal.db`) and the uploads directory before any schema-sensitive release.
- Keep **Issue** and **Send** as separate operator actions after release.

## Required production configuration

```text
DEPLOY_ENV=production
SITE_URL=https://ieeesahrdaya.com
CERTIFICATE_RENDER_CAPABILITY_KEY=<production-only random 32+ character value>
MAIL_DELIVERY_MODE=disabled
```

This is the normal application-release state. It enables certificate rendering and verification while outbound notification/certificate delivery remains blocked. The mail provider and SMTP transport do not need to be activated for the platform deployment itself.

If live certificate email is separately authorized later, configure Gmail SMTP and then set:

```text
MAIL_DELIVERY_MODE=live
```

Mail is configured at bootstrap from environment variables:

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=<full Gmail or Google Workspace address>
SMTP_PASSWORD=<Google App Password; never the normal account password>
SMTP_TLS=false  # port 587 uses STARTTLS; true is implicit TLS
SMTP_FROM=IEEE Sahrdaya <same approved Gmail/Workspace sender>
```

`SMTP_FROM` must be an address permitted by the configured SMTP account/domain. The application treats SMTP success as **Accepted**, never as proof of inbox delivery.

Before enabling live production mail, enable Google 2-Step Verification and create a dedicated App Password for this application. For a Google Workspace sender, also confirm the sender/domain policy allows the chosen From address. These checks block live certificate email, not a mail-disabled application deployment.

## Pre-deploy checks

1. Record current production Git SHA and the Levelrail `ieee-prod` app state (running image digest and `/healthz` build fingerprint).
2. Confirm the release candidate is a reviewed fast-forward/merge from the staging-accepted code.
3. Confirm CI is green for the exact candidate SHA.
4. Confirm staging `/`, `/healthz`, `/verify`, and an ACTIVE synthetic `/c/:token` have passed browser acceptance.
5. Confirm staging `/_/` renders the IEEE OAuth completion page.
6. Confirm no synthetic staging data remains after acceptance restores.
7. From the exact release-candidate working tree, run the certificate release preflight against the intended production environment file:

```bash
EXPECTED_SHA=<exact-staging-accepted-candidate-sha> \
CHECK_RUNTIME=0 \
TARGET_ENV=production \
BASE_URL=https://ieeesahrdaya.com \
ENV_FILE=/path/to/rendered-production.env \
./scripts/certificate-release-preflight.sh
```

The environment file must stay outside Git. This pre-deploy pass requires a clean checkout at the explicit candidate SHA, a production-only renderer key, and an explicit `MAIL_DELIVERY_MODE=disabled`. It does not require SMTP/provider configuration while live mail is disabled, and it does not require certificate routes to exist on the still-old production deployment.

## Backup and rollback point

Immediately before production deployment:

- create a full backup of the production database and uploads (`scripts/ieee-backup-export.sh`), and confirm it restores;
- store it outside the live volume;
- record its path, byte size, checksum, and creation time;
- verify the archive can be listed/read before deployment;
- record the pre-deploy `main` SHA.

Application rollback and data rollback are separate operations. Code rolls back by redeploying the previous image through Levelrail (or re-pinning `deploy/production`); data is restored from backup only when the migration state requires it, and only from the recorded archive.

## Post-deploy, before any issuance

Verify all of the following while the certificate registry may still be empty:

- `/` → HTTP 200;
- `/healthz` → HTTP 200;
- `/verify` renders with production site design language;
- `/healthz` → HTTP 200 with `ok: true` (503 means a check failed);
- `/_/` renders the IEEE OAuth completion page;
- `/admin/certificates` loads for a role with `certificates.view`;
- the registry remains read-only: lifecycle changes still happen only in the event-scoped certificate workflow;
- registry recipient email is present only where that event also grants `registrations.view`;
- registry delivery error detail is present only where that event also grants `certificates.send`;
- Certificate Template Studio loads on an existing event;
- renderer fonts and capability key are healthy;
- production logs contain no migration or renderer startup errors.

From a clean checkout of the exact `main` SHA that CI/CD deployed, rerun the same preflight with runtime checks enabled and confirm the SHA matches the CD `TESTED_SHA` evidence:

```bash
EXPECTED_SHA=<exact-deployed-main-sha> \
CHECK_RUNTIME=1 \
TARGET_ENV=production \
BASE_URL=https://ieeesahrdaya.com \
ENV_FILE=/path/to/rendered-production.env \
./scripts/certificate-release-preflight.sh
```

This post-deploy pass must prove root/health/verification HTTP success, the verification UI marker, the app-owned OAuth landing at `/_/`, and mail-disabled safety before any certificate issuance.

## Optional future live-mail activation

Do not perform this section while an operator-level no-mail freeze is in effect. Live mail is a separate change after the application release. When explicitly authorized, first configure SMTP and run:

```bash
EXPECTED_SHA=<exact-deployed-main-sha> \
CHECK_RUNTIME=1 \
REQUIRE_MAIL_LIVE=1 \
TARGET_ENV=production \
BASE_URL=https://ieeesahrdaya.com \
ENV_FILE=/path/to/rendered-production.env \
./scripts/certificate-release-preflight.sh
```

Only after that gate passes should a controlled SMTP acceptance test be considered.

## SMTP acceptance test

Do this only after live mail has been explicitly authorized, using only the signed-in operator's authorized test inbox:

1. Open an event with a published certificate template.
2. Confirm **Mail transport ready** reports `SMTP`, `LIVE`, `ACCEPTED ONLY`.
3. Use **Test Email**. It must remain `[TEST / NOT VALID]` and must not create a certificate, batch, or outbox job.
4. Confirm the message is accepted by SMTP and arrives in the intended inbox.
5. Inspect desktop/mobile email rendering and both links.
6. Confirm the sample Credential ID remains `TEST-NOT-VALID` and does not verify as a real credential.

If SMTP rejects the message, the readiness state is wrong, or the message does not arrive reliably, stop. Do not issue the real workshop batch.

## Permission acceptance

At minimum verify these role boundaries in production after deployment:

- `certificates.view` → Template/Registry read access;
- `registrations.view` in the same event scope → registry recipient email visibility;
- `certificates.manage_templates` → create/edit/publish template versions and `[TEST / NOT VALID]` Test Email;
- `certificates.issue` → recipient Review and Issue;
- `certificates.send` → Send, Retry failed, and registry delivery-error detail;
- `certificates.revoke` → Revoke and Replace/Supersede.

A user without the relevant capability must not gain access by deep-linking directly to an API route or admin page.
## Rollback triggers

Stop the release and consider rollback if any of these occur:

- Migration or boot-refusal errors in the web log;
- certificate renderer returns 5xx or mismatched dimensions;
- public verification exposes private recipient data;
- `/_/` stops rendering the IEEE OAuth completion page;
- certificate permissions are broader than intended;
- SMTP readiness reports ready when SMTP host/port/sender are incomplete;
- existing registration/payment/event workflows regress.

## Deferred real rollout

The following are intentionally outside this deployment runbook and remain deferred until the workshop operator is ready:

- final Cybersecurity certificate artwork selection;
- final attendee/eligibility list;
- production Issue;
- sample credential review after Issue;
- production Send;
- SMTP acceptance/failure monitoring for the real batch.

`attendance_qualified` remains disabled until genuine multi-session attendance records exist.
