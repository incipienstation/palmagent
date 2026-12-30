# 0028. Commit routine policy in the retained Go scheduler

- Date: 2026-12-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1189](https://github.com/incipienstation/palmagent/pull/1189) on [2026-12-30](https://github.com/incipienstation/palmagent/commit/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af)
- Implementation review: [The scheduler saves cadence and run history with the immutable Task dispatch in a single transaction before returning its ID](https://github.com/incipienstation/palmagent/blob/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af/apps/task-watch/internal/schedule/storage.go#L211-L241)
- Supersedes: [0023](0023-go-routine-scheduler.md)

## Question and constraints

[0023](0023-go-routine-scheduler.md) separated calendar and deadline decisions
from the owner of definitions, capacity and history. A change to admission
could require rebuilding both sides. Scripts must still run with a suspended
web process. A restart or lost reply cannot justify a second launch.

## Decision

The retained application verifies its bundled Go scheduler and shares the
locked application file description with that process. Validate the lease
before accessing the database. Give the scheduler authority over routine
definitions, validation, local calendar, due selection, capacity, admission,
history, pending dispatch and settlement. Keep the public gateway read-only
for routine requests it handles directly.

Serialize commands over inherited pipes. Commit cadence, run history and
any immutable Task request together. Manual runs preserve cadence. Persist
the worktree identity before issuing a script launch. A recovered running
script can only be inspected under its original identity. Record completion
before acknowledging host files. Retry unresolved work on a deadline or
host change. Preserve missed-run handling and the original Task request
when a coordinator resumes.

Keep process control, worktree preparation, stop, inspection, cleanup and
maintenance checks in the Rust application and retained host. The private
status socket carries revision, active count and agent readiness. A ready
coordinator delivers admitted requests through ordinary Task creation.

## Options and rationale

A web timer cannot run independently of web availability. A read-only Go
timer and a Rust policy engine duplicate the responsibility for deciding
when to act. Keeping policy and its transaction together lets the host
execute a bounded job with a durable identity and a defined outcome.

## Consequences

The scheduler now needs a write connection. File ownership, lease checks
and a matched application and scheduler become part of the recovery
contract. Stop admission on loss of the scheduler. An acknowledgement
failure can retain a busy slot even after completion until the next retry.

## Follow-up

This decision replaces [0023](0023-go-routine-scheduler.md) while
retaining its independent lifetime and calendar behavior. Restore the
application and scheduler as a pair. Verify pending identities and older
retained hosts when changing either protocol.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170), [#1189](https://github.com/incipienstation/palmagent/pull/1189)
- Tests: [Admission, contention and recovery](../../apps/task-watch/internal/schedule/service_test.go), [Local calendar](../../apps/task-watch/internal/schedule/calendar_test.go), [Suspended web process and rollback](../../apps/server/tests/integration/native-script-runtime.test.ts)
- Discussion and other evidence: [Agent routine delivery](../RUST-MIGRATION.md#agent-routines)
