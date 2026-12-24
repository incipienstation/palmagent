# 0019. Serve project Task history cursors through an optional Go API

- Date: 2026-12-24
- Status: Superseded
- Implementation: Implemented
- Adopted via: [#1157](https://github.com/incipienstation/palmagent/pull/1157) on [2026-12-24](https://github.com/incipienstation/palmagent/commit/c93f7ab5863c1a155849d116b36a80e756bbc8bb)
- Implementation review: [The gateway opens the configured history subscription only for project Task transcript streams and rejects failed handshakes.](https://github.com/incipienstation/palmagent/blob/c93f7ab5863c1a155849d116b36a80e756bbc8bb/apps/server/src/modules/tasks/adapters/inbound/stream.ts#L23-L36)
- Superseded by: [0020](0020-go-task-owner.md)

## Question and constraints

The browser can recover a burst of transcript changes from a single committed
sequence. It needs the current Task snapshot, account limit changes and session
revocation on the same connection. [ADR 0018](0018-task-event-stream.md) keeps
execution and writes with the existing owners. [ADR 0005](0005-separate-assistant-conversations.md)
isolates Pinky. [ADR 0015](0015-execution-file-inputs.md) keeps file bodies private.

## Decision

Opt in per server. The TypeScript gateway authenticates each request and keeps
the browser SSE contract. The Go application serves a private history cursor
stream. It uses a read-only Rust gRPC subscription tied to the same project
database. Once the first head arrives, the gateway takes a fresh snapshot and
forwards advances beyond its sequence. Clients fetch the display records through
the existing authenticated history API.

## Options and rationale

The default in-process event hub is cheap and needs no extra services. It depends
on local publication. Forwarding every committed event through Go would carry
sensitive payloads and impose replay costs on a cursor-only consumer. Polling
the indexed head in Rust allows one notification to cover several commits.
Keeping the public listener in TypeScript preserves live revocation and avoids
duplicating authentication in Go.

## Consequences

Each connection occupies one of eight shared reader slots. Polling adds latency
and idle work. An unavailable or mismatched reader fails the initial request.
A broken subscription ends the public stream so reconnect can refresh the snapshot.
No other stream or database write changes ownership.

## Follow-up

[ADR 0020](0020-go-task-owner.md) replaces the polling cursor subscription.
Installed coordinators now start the Go writer and take their history stream
from that process. The standalone raw diagnostic in [ADR 0018](0018-task-event-stream.md)
remains separate. For rollback, restart the previous compatible release with
its original configuration after the current owner has released the lease.

## References

- Implementation PRs: [#1157](https://github.com/incipienstation/palmagent/pull/1157)
- Tests: [Authenticated stream, durable catch-up and disconnect](../../apps/server/tests/integration/http.test.ts), [Raw replay isolation](../../apps/task-watch/tests/contract.py)
- Discussion and other evidence: [Original opt-in instructions](https://github.com/incipienstation/palmagent/blob/c93f7ab5863c1a155849d116b36a80e756bbc8bb/docs/performance/task-stream.md#optional-go-api)
