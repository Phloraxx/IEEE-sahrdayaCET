# Documentation

Two kinds of markdown live here. Everything in this folder is current; anything
that describes how the site *used to* work is in [`archive/`](./archive/).

## Current

| Document | What it answers |
|---|---|
| [architecture.md](./architecture.md) | How the single runtime is put together: request ownership, data layer, rendering, caching. |
| [security-architecture.md](./security-architecture.md) | Trust boundaries, session and OAuth handling, authorization, what is deliberately not secret. |
| [deployment.md](./deployment.md) | Staging from a workstation, production through CI → CD → Levelrail, `/healthz`, rollback. |
| [release-checklist.md](./release-checklist.md) | The runbook to follow before a production release. |
| [sqlite-migrations.md](./sqlite-migrations.md) | How schema changes are made: one schema file, forward steps, `SCHEMA_VERSION`. |
| [certificate-production-runbook.md](./certificate-production-runbook.md) | Issuing, sending and revoking certificates on production. |

The product and design references sit at the repository root, because they are
read before the code:

- [`../README.md`](../README.md) — what this is, the stack, local development, CI/CD.
- [`../PRODUCT.md`](../PRODUCT.md) — what the product is for and what it refuses to be.
- [`../DESIGN.md`](../DESIGN.md) — tokens, typography, motion and page patterns.
- [`../AGENTS.md`](../AGENTS.md) — the contract for anyone (or anything) changing the code.

## Archive

`archive/` holds dated planning notes, phase plans and post-mortems that were
written while the feature was being built. They are kept because they record
*why* decisions were made, not because they describe the current system. The
`event-lifecycle/` series in particular documents the delivery plan for the
registration engine and is historically useful; it is not a specification of
what runs today.

Read `archive/` only when you need the history. If an archived document
contradicts a current one, the current one wins.
