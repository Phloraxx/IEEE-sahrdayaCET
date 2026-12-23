# Documentation

Two kinds of markdown live here. Everything in this folder is current.
Historical documents were removed from the tree and remain only in git
history — see [`archive/`](./archive/).

## Current

Local work: [participant journey plan](participant-experience.md) · [acceptance log](participant-checks.md).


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
- [`./product.md`](./product.md) — what the product is for and what it refuses to be.
- [`./design.md`](./design.md) — tokens, typography, motion and page patterns.
- [`../AGENTS.md`](../AGENTS.md) — the contract for anyone (or anything) changing the code.

## Archive

`archive/` no longer holds documents — only a pointer. The dated planning
notes, phase plans and post-mortems that were kept there described systems
that no longer exist (PocketBase-era APIs, Dokploy deploys) and misled
readers often enough that they were removed from the tree. The full text
remains in git history at `ebf9513f`; see [`archive/README.md`](./archive/README.md).

If you need the history, read it there. If an archived document contradicts
a current one, the current one wins.

- [INFINIA staging controls, launch register and rollback](infinia-staging.md)
