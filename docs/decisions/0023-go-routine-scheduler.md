# 0023. Schedule routines in a retained Go process

- Date: 2026-12-24
- Status: Proposed
- Implementation: Partial
- Review question: Should the independent application delegate calendar policy and wakeups to Go?

## Question and constraints

Script schedules must survive a suspended or restarted web process. Agent runs
need a ready Tasks coordinator. A crash cannot authorize another script launch
or a second Task for an unacknowledged admission.

## Decision

The retained application verifies the bundled Go binary and starts its scheduler
under the application lease. Go validates cron expressions, resolves local time,
selects due IDs from a read-only snapshot and arms deadlines. Host record changes
trigger reconciliation. The application keeps serialized admission, atomic cadence
and receipt writes, and execution supervision. Go pushes revision, active count
and agent readiness to the coordinator on a private Unix socket.

## Options and rationale

A coordinator timer loses independent execution during web restart. A fixed
application tick also reads idle state. An independent clock can sleep between
deadlines and receives explicit wakeups after mutations and host changes.

## Consequences

There is one additional process per retained application. Scheduler failure
requires owner recovery. Maintenance and transient failures can delay delivery.
Startup skips missed deadlines and preserves pending dispatch identities.

## Follow-up

Verify retained execution, local calendar vectors, restart and rollback before
recording adoption. Older releases keep their bundled scheduler and schema.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170)
- Tests: [Calendar parity](../../apps/task-watch/internal/schedule/calendar_test.go), [Suspended web and restart](../../apps/server/tests/integration/native-script-runtime.test.ts), [Admission rollback](../../apps/palmagent-runtime/tests/routines.rs)
- Discussion and other evidence: [Agent routines](../RUST-MIGRATION.md#agent-routines)
