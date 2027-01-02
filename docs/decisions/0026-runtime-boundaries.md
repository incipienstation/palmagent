# 0026. Match runtime transports to ownership and recovery

- Date: 2026-12-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1189](https://github.com/incipienstation/palmagent/pull/1189) on [2026-12-30](https://github.com/incipienstation/palmagent/commit/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af)
- Implementation review: [Journal replay rejects gaps and exposes settled command receipts only with the page reaching the same snapshot head](https://github.com/incipienstation/palmagent/blob/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af/apps/task-watch/internal/execution/follow.go#L156-L203)

## Question and constraints

Commands can change several rows in one transaction. A synchronous callback
may need the resulting identity before it can return. Text arrives much more
frequently than commands. A slow browser must never block a provider, and
a restarted coordinator must recover both pending input and committed output.

## Decision

Use separate protocols for separate lifetimes.

- Use private, release-matched parent and child pipes for serialized commands.
  The coordinator sends one JSON request at a time. Task and journal replies
  have a byte length. The retained application and scheduler use line-delimited
  request and reply messages. A parent passes the relevant lock descriptor
  only to the child that needs it. Check the lock against the expected file.
- Keep the execution journal and project database compatible with retained
  processes. Commit a sequence and its effects before publishing a cursor.
  Fold adjacent text for the same turn and session into bounded transactions
  while preserving every event. Start the first write immediately. Keep one
  asynchronous provider write in flight, and combine only waiting text.
  A command, different event kind or session ends the group. Acknowledge
  delivery only with the corresponding durable events.
- Use file notifications to wake readers across independently replaceable
  processes. Cross the SQLite writer lock after WAL activity, then read a
  committed snapshot. Check the retained process identity while registering
  for process exit. A lost watch closes the affected channel. Retries belong
  to outstanding work, deadlines and failure recovery.
- Keep public HTTP and SSE in the gateway. Route remaining feature requests
  through the private HTTP socket. Use private sockets for independently
  connected readers and scheduler status. Keep the optional gRPC event
  reader for [diagnostics](0022-go-diagnostic-reader.md).

## Options and rationale

An all-gRPC design would need the same lease checks, claim receipts, cursors
and replay rules. It would also put a protocol between the live writer and
its subscribers. Periodic scans add idle reads and delay isolated updates.
Sending every token through a separate stream creates a second queue to
recover after disconnect. The durable source already records the order.

## Consequences

A synchronous receipt can block its caller. Bound the work per page and
protect the coordinator with a receipt deadline. Keep blocking pipe I/O off
the main thread. Send blocking and asynchronous requests down the same
ordered pipe. Give each kind a separate return channel so a control call
cannot consume a pending provider receipt. A missing reply leaves the outcome uncertain. Reattach using
the original identity and inspect the committed receipt before deciding to
retry. Never repeat an uncertain provider invocation.

## Follow-up

For capable releases, [0035](0035-execution-host.md) puts the journal and
the execution host in one Go process. The private adapter pipe carries
provider events and claimed command identities. Earlier releases retain
the separate journal protocol.

Exercise writer contention, partial delivery, controller replacement and
rollback together. Revisit the protocol if peers must upgrade independently
without a stable journal, or if profiling shows that waiting for synchronous
receipts dominates live delivery. Preserve [file input compatibility](0015-execution-file-inputs.md).

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170), [#1173](https://github.com/incipienstation/palmagent/pull/1173), [#1189](https://github.com/incipienstation/palmagent/pull/1189)
- Tests: [Provider replacement and lock contention](../../apps/server/tests/integration/execution.test.ts), [Replay and process exit](../../apps/server/tests/integration/native-task-owner.test.ts), [Committed delivery](../../apps/task-watch/internal/owner/hub_test.go)
- Discussion and other evidence: [Task stream and diagnostics](../performance/task-stream.md), [Provider to browser comparison](../performance/backend-stream.md)
