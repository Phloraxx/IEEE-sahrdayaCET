# Security policy

This repository is the code behind **ieeesahrdaya.com** — a public site with
event registration, payments, certificates and a staff workspace. It is
proprietary software that is published for reading, not for reuse (see
[LICENSE](./LICENSE)).

## Reporting a vulnerability

**Do not open a public issue, and do not test against production.**

Use GitHub's private reporting: *Security → Report a vulnerability* on this
repository. If that is unavailable, write to the webmaster address published on
the site and say you have a security report, without details.

Please include: what you found, the URL or file, the steps to reproduce, and
what an attacker could achieve. A proof of concept is welcome; a working
exploit against production user data is not.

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
