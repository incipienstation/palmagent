# 0036. Use Go for packaged CLI routing and installation policy

- Date: 2027-01-02
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1254](https://github.com/incipienstation/palmagent/pull/1254) on [2027-01-02](https://github.com/incipienstation/palmagent/commit/605efd013cb00262f807e43fea094c7d67c7b423)
- Implementation review: [The Go driver checks admission before switching, verifies before commit and restores only when the staged pair supports rollback](https://github.com/incipienstation/palmagent/blob/605efd013cb00262f807e43fea094c7d67c7b423/apps/task-watch/internal/installation/update.go#L51-L132)

## Question and constraints

A standalone launcher must follow the active installation. Retained commands must use their
pinned release. Updates can restart the application or fail during handoff. Existing CLI and
operator contracts, signed artifacts, locks and rollback rules must survive the transition.

## Decision

Advertise `cli: 1` and `installationPolicy: 1` independently. Go handles packaged help,
version, compatibility and supported local control commands. Delegate remaining commands
with their original arguments. Generate CLI metadata from the same source used by the
TypeScript compatibility entrypoint.

Run fresh installation sequencing and standalone update policy in Go under the existing
installation lock. Keep signed release preparation in Rust. The CLI supplies host operations,
including provisioning, plugin management and receipt persistence. Resume the pinned pair
after interruption. Require explicit recovery for storage-incompatible failures.

## Options and rationale

Adding policy to the daemon increases coupling to a long-lived supervisor. Separate
TypeScript and native policy for current packages would require reconciling two sets of
activation decisions. A release-selected Go driver can use the same checked host operations
while preserving the existing daemon protocol.

## Consequences

Older releases use their existing entrypoints and Rust update driver. Installed Node remains
required for delegated CLI commands, application coordination, host effects and provider SDKs.
A successful native help or status command alone cannot justify removing it.

## Follow-up

This revises the update policy in [backend ownership](0025-backend-ownership.md).
Retain Node until package, recovery and retained release tests pass without it.

## References

- Implementation PRs: [#1254](https://github.com/incipienstation/palmagent/pull/1254)
- Tests: [Installation contracts](../../apps/server/tests/modules/installation/installation-service.test.ts), [package smoke](../../scripts/pkg-smoke.mjs), [native view control](../../scripts/lib/pkg-smoke-view.mjs), [incomplete policy requests](../../apps/task-watch/internal/installation/flow_test.go)
- Discussion and other evidence: [Standalone updates](../RUST-MIGRATION.md#standalone-updates)
