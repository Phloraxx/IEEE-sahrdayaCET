# Security policy

This repository is the code behind **ieeesahrdaya.com** — a public site with
event registration, payments, certificates and a staff workspace. It is
proprietary software that is published for reading, not for reuse (see
[LICENSE](./LICENSE)).

## Reporting a vulnerability

**Do not open a public issue, and do not test against production.**

Use [GitHub private vulnerability reporting](https://github.com/Phloraxx/IEEE-sahrdayaCET/security/advisories/new).
If you cannot use GitHub, contact the branch through the
[contact page](https://ieeesahrdaya.com/contact) and ask for a private channel
before sharing details.

Include the affected route or file, the version or commit if known, the expected
and observed behavior, and potential impact. Use synthetic data and redact
credentials, tokens, and personal information from any attachments.

## What is in scope

- authentication and session handling (`/auth/google`, `__Host-ieee_session`);
- authorization on `/api/*`, the workspace and the admin routes;
- registration, pricing, payment session and webhook handling;
- certificate issuance, delivery, verification and download;
- anything that exposes another person's data (names, phone, email, payment
  state).

## What is not

- findings from automated scanners with no demonstrated impact;
- missing security headers on routes that carry no user data;
- rate limiting or email-enumeration reports that need no account;
- anything requiring a compromised browser, an already-stolen session cookie,
  or physical access to a device.

## What we do

We acknowledge a report within a few days, confirm the fix with you before the
change is described publicly, and credit you in the commit if you want that.
Payment and certificate data are never used for testing: any reproduction needs
synthetic data, and we will not deploy a fix to production without a test that
would have caught the issue.

## Supported versions

Production runs `main`. Fixes land there; older commits are not maintained.
