# Contributing to IEEE Sahrdaya

The source is public for review. The [license](./LICENSE) describes permitted
uses. For a substantial change, agree on the scope with the maintainers first.

## Choose the right channel

- Report a reproducible software bug or propose an improvement through
  [GitHub Issues](https://github.com/Phloraxx/IEEE-sahrdayaCET/issues/new/choose).
- Report a vulnerability privately using [the security policy](./SECURITY.md).
- Use the [branch contact page](https://ieeesahrdaya.com/contact) for
  event, account, ticket, or certificate support.

Use synthetic records in issues, screenshots, tests, and logs. Never include
credentials, attendee data, payment details, certificate tokens, or database
backups. Keep discussion constructive and focused on the work.

## Open a pull request

1. Start from `main` and target `main` for ordinary changes. There is no
   long-lived `dev` branch: work lands by squash-merged pull request, and
   CD deploys `main` after CI passes.
2. Follow the [local setup](./README.md#run-locally) and [repository contract](./AGENTS.md).
   Include relevant behavioral coverage when fixing a regression.
3. Run the [checks](./README.md#checks) for the affected code. Changes to the
   browser, HTTP routes, or release workflow should also pass the compiled
   release gate.
4. Open a pull request with a concise title such as `fix(events): preserve the selected year`.
   Describe the user-visible effect, what you tested, and any migration or
   deployment implications. Update the owning guide when behavior changes.

See the [release checklist](./docs/release-checklist.md) for staging acceptance
and production promotion.
