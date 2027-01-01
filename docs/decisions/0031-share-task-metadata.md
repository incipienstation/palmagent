# 0031. Share Task metadata and schedule notifications in Go

- Date: 2027-01-01
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1238](https://github.com/incipienstation/palmagent/pull/1238) on [2027-01-01](https://github.com/incipienstation/palmagent/commit/6cefd0ce4b7b3f13343e99e7bf6e03c62ab768e7)
- Implementation review: [The gateway registers the reader before the authorized snapshot, requests one limits observer for the first viewer and hands off the history fence](https://github.com/incipienstation/palmagent/blob/6cefd0ce4b7b3f13343e99e7bf6e03c62ab768e7/apps/task-watch/internal/owner/metadata.go#L211-L247)

## Question and constraints

The gateway already checks sessions and serves committed history. A separate
coordinator response per browser still held listeners, timers and output
queues. Device revocation traversed all active session tokens in the coordinator.
Reminder deadlines were computed separately from their committed receipts.

Preserve [session scope](0027-go-snapshot-reads.md), [Task ordering](0030-project-retained-executions.md),
[Pinky isolation](0005-separate-assistant-conversations.md) and the
[transport and recovery rules](0026-runtime-boundaries.md).

## Decision

Let the owner responsible for the state manage its live consumers and
deadlines. Register each canonical stream in the Go gateway before reading
the authorized snapshot. Keep one private duplex feed for project metadata,
update notices, read invalidations and demand for account limits. Share
one observer per visible Task. Only the coordinator uses provider handles.
Keep the existing history cursor, release handoff and legacy route fallback.

Consume a single-use action grant in the coordinator. Recheck the current
session, revoke eligible devices and return the device projection together
in the writer. Keep WebAuthn and OAuth verification in their existing adapters.

Arm the earliest committed reminder separately for each database. The
coordinator posts the message and acknowledges the original reminder.
The Go project owner sends requested Web Push notifications through a
bounded queue outside the write transaction. Preserve the VAPID key file.
New Pinky turns continue to use the [Brain](0011-pinky-brain.md). Retained
clients from the earlier tool implementation can finish through their own
release, control socket and execution journal.

## Options and rationale

A stream per browser was simple but duplicated subscriptions across tabs.
Moving provider access into the gateway would also move external credentials
and runtime dependencies. Sharing the coordinator feed confines provider
work to the adapter and keeps browser backpressure local to each stream.

## Consequences

A slow browser can lose its stream and must rehydrate on reconnect.
A broken feed affects all of its streams. Compatibility requests can still
use the route adapter. Web Push remains best effort. A full queue, process
exit or network failure can lose a notification. Notification failure cannot
undo a committed Task or reminder.

## Follow-up

This narrows the per-connection coordinator role in [0030](0030-project-retained-executions.md).
Revisit delivery guarantees if notifications require durable retry receipts.

## References

- Implementation PRs: [#1238](https://github.com/incipienstation/palmagent/pull/1238)
- Tests: [HTTP and stream recovery](../../apps/server/tests/integration/http.test.ts), [Device revocation](../../apps/server/tests/integration/native-task-owner.test.ts), [Deadline changes](../../apps/task-watch/internal/owner/hub_test.go), [Web Push](../../apps/task-watch/internal/notify/push_test.go)
- Discussion and other evidence: [Migration inventory](../RUST-MIGRATION.md#live-metadata-and-delivery), [Reconnect measurements](../performance/backend-stream.md#shared-project-metadata)
