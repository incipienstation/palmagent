# 0030. Project committed execution output in the Go Task owner

- Date: 2026-12-31
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1221](https://github.com/incipienstation/palmagent/pull/1221) on [2026-12-31](https://github.com/incipienstation/palmagent/commit/ec42fdc1a853607e4ef302bafe26f6b1bec2613e)
- Implementation review: [The Go Task owner verifies the session and raw cursor, appends the journal prefix and records pending reply captures in one transaction](https://github.com/incipienstation/palmagent/blob/ec42fdc1a853607e4ef302bafe26f6b1bec2613e/apps/task-watch/internal/owner/project.go#L130-L147)

## Question and constraints

A retained provider can keep writing while the coordinator restarts. The
journal records provider facts and the Task database records what the user
can read. Their leases, lifetimes and recovery cursors differ. Passing every
text payload to the coordinator and back to the same Go process copies the
data twice and splits the ordering decision across two runtimes.

Preserve [runtime compatibility](0026-runtime-boundaries.md), the
[session boundary](0027-go-snapshot-reads.md), [Pinky isolation](0005-separate-assistant-conversations.md)
and [Routine admission](0028-go-routine-policy.md). A file notification can
precede a commit. A missing delivery acknowledgement cannot authorize replay.

## Decision

Use the same Go owner in Linux development and installed Task and Pinky
databases. Bootstrap each database under its own inherited lease. Keep the
v1 execution journal readable by retained hosts. Commit creation, the queue
reservation and the initial prompt together. Resolve Routine delivery by
matching the committed project Task against the original request inside the
scheduler's settlement transaction.

Within a bounded journal page, project a contiguous prefix of project text
or one compatible control at a time. Check execution identity, generation,
session and sequence. Release the journal snapshot before taking the Task
write lock. Commit the events, control state, conversation, capture references
and raw cursor together. Publish after commit. Pass other events to the
adapter in order and recheck the active turn before the next prefix. Replay
checks the saved prefix for gaps and preserves terminal evidence. File
capture runs outside the transaction and can resume by reply identity.

Use the shared HTTP contract for the web client, mounted routes and generated
Go read paths and snapshot envelope. For canonical Task subscriptions,
register metadata observers first, read authorization and initial data
together, then subscribe and reread the history head. Preserve a private
fallback for incompatible records. Refresh eligible session activity through
the writer and recheck authorization in the serving snapshot.

## Options and rationale

One shared database would couple host retention to product migrations.
A second consumer would duplicate the Task lease and recovery protocol.
Reusing the owner's journal connection avoids both costs. A writer barrier
protects the final commit. Under a continuous writer, coalesced file changes
can also trigger a read of the already committed prefix. An idle journal
requires no periodic read.

## Consequences

More frequent progress under load can increase CPU time. Sparse latency and
reconnect latency need separate measurements. Delivery still depends on the
coordinator for provider-specific effects, legacy formats, live metadata and
external I/O. Roll back the coordinator and gateway together and retain the
original execution hosts.

## Follow-up

This amends the bootstrap and source-development choices in [0025](0025-backend-ownership.md)
and the session refresh and initial stream delegation in [0027](0027-go-snapshot-reads.md).
Their remaining ownership and authorization rules continue to apply.
[0031](0031-share-task-metadata.md) replaces the private metadata stream
per canonical reader with one connection to the coordinator. The gateway
still reads the initial committed snapshot and fences subsequent history.
Retiring the installed Node runtime requires independent compatibility
evidence for the [remaining adapters](../RUST-MIGRATION.md#installed-node-runtime).

## References

- Implementation PRs: [#1221](https://github.com/incipienstation/palmagent/pull/1221)
- Tests: [Recovery and rollback](../../apps/task-watch/internal/owner/recovery_test.go), [Busy writer](../../apps/task-watch/internal/execution/follow_test.go), [Retained journal](../../apps/server/tests/integration/native-task-owner.test.ts), [HTTP and streams](../../apps/server/tests/integration/http.test.ts), [Routine settlement](../../apps/task-watch/internal/schedule/service_test.go)
- Discussion and other evidence: [Execution journal](../RUST-MIGRATION.md#execution-journal), [Browser measurements](../performance/backend-stream.md#direct-journal-projection)
