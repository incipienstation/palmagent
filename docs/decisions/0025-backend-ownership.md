# 0025. Put installed product policy in Go

- Date: 2026-12-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1189](https://github.com/incipienstation/palmagent/pull/1189) on [2026-12-30](https://github.com/incipienstation/palmagent/commit/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af)
- Implementation review: [The Go Task owner checks the current request identity before clearing an answer or approval and recording the resulting status](https://github.com/incipienstation/palmagent/blob/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af/apps/task-watch/internal/owner/admission.go#L61-L91)

## Question and constraints

Provider output can outlive the web process. A routine can start while a Task
is being recovered. A Pinky worker can ask a question in the middle of either.
Each decision needs one authoritative owner, an ordering rule and a way to
recover after replacement. Rebuilding the system supervisor for a change to
message handling also slows down local iteration.

The constraints on account selection, [Pinky isolation](0005-separate-assistant-conversations.md),
[worker decisions](0012-pinky-worker-decisions.md) and
[execution files](0015-execution-file-inputs.md) still apply.

## Decision

Default to Go for frequently changing installed backend policy. Locate each
decision beside the state and commit that make it durable.

- The leased Task owner handles admission, queue transitions, turn identity,
  approvals, recovery, rendering, authenticated snapshot reads and stream delivery.
- Execution hosts and the API use the Go journal for reservations, ordered
  provider output, delivery claims and receipts. Each invocation retains its
  own process lifetime and release identity.
- Give Pinky a separate thread owner. Keep its Brain journal, worker outbox,
  memory and reminders separate from project history. Preserve the source of
  earlier conversations and the identity of accepted work.
- The retained Go scheduler owns routine definitions, deadlines, admissions
  and run history. It issues work through the application that holds its lease.

Keep the web client, shared contracts, provider SDKs and protocol adapters,
authentication ceremonies, schema bootstrap and host-facing integrations
in TypeScript. Keep process supervision, watchdogs, retained script execution,
activation and recovery of releases in Rust. Use the existing local adapters
for source development and older launch modes. Select one owner at startup.

## Options and rationale

Keeping product policy split across all three runtimes forces a caller to
reconstruct decisions from separate snapshots. A full rewrite would move
working provider libraries, terminal transport and low-level host code at the
same time as their recovery contracts. A feature can move independently when
the selected owner can validate the relevant state and commit it together.

## Consequences

Go adds processes, toolchain maintenance, IPC and resident memory. The
[matched build and stream trials](../performance/backend-stream.md) found
a shorter Routine edit cycle and faster burst delivery. The two native
executables grew in aggregate. Idle memory increased, and the earlier Node
and Rust path used less CPU at 50 events per second. Measure each workload
separately when moving another feature. Retained adapters require parity tests.
Revisit the split if a transition needs cross-process locking, the number of
long-lived peers dominates resource use, or a supported host loses required
kernel capabilities.

## Follow-up

[0030](0030-project-retained-executions.md) moves SQLite bootstrap to the
Go owner and makes the Go gateway the default for Linux source development.
[0031](0031-share-task-metadata.md) assigns canonical Task metadata fan-out,
device projections, Web Push and reminder deadlines to Go.
[0032](0032-retain-native-terminals.md) assigns the retained PTY and screen
to Rust for capable releases.
[0034](0034-go-application-services.md) moves terminal viewer authorization,
login proofs, file delivery and application scheduling to Go.
[0035](0035-execution-host.md) puts the retained journal in the Go host
and isolates provider calls in a private adapter.
[0036](0036-installation-policy.md) assigns packaged command routing and
installation sequencing to Go. Rust retains signed release preparation.

Apply the [migration gates](../RUST-MIGRATION.md#gates-for-every-slice)
before transferring another feature. Recheck the [runtime contracts](0026-runtime-boundaries.md)
when changing ownership. Evaluate new functionality by its lifecycle and
state, without inferring responsibility from the language of the entrypoint.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170), [#1189](https://github.com/incipienstation/palmagent/pull/1189)
- Tests: [Retained turns and journal](../../apps/server/tests/integration/native-task-owner.test.ts), [Pinky isolation and HTTP contracts](../../apps/server/tests/integration/http.test.ts), [Routine recovery](../../apps/server/tests/integration/native-script-runtime.test.ts)
- Discussion and other evidence: [Ownership inventory](../RUST-MIGRATION.md), [Backend architecture](../ARCHITECTURE.md), [Stream and build measurements](../performance/backend-stream.md)
