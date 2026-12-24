# 0020. Publish project Task history from the Go writer

- Date: 2026-12-24
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1166](https://github.com/incipienstation/palmagent/pull/1166) on [2026-12-24](https://github.com/incipienstation/palmagent/commit/f88c1a991bdfa60f14e4fd0ac30714e666f2cfa9)
- Implementation review: [Nested commits transfer pending heads to the parent. Only a successful outer SQLite commit publishes them to the hub.](https://github.com/incipienstation/palmagent/blob/f88c1a991bdfa60f14e4fd0ac30714e666f2cfa9/apps/task-watch/internal/owner/owner.go#L193-L219)
- Supersedes: [0019](0019-go-history-stream.md)

## Question and constraints

A browser watching an idle project Task should cause no repeated history queries.
The writer knows the new head, but the separate reader in [0019](0019-go-history-stream.md)
has to discover it. A notification before commit could invalidate history that
later rolls back. A crash after commit must be recoverable from SQLite alone.

[0005](0005-separate-assistant-conversations.md) isolates Pinky.
[0015](0015-execution-file-inputs.md) keeps file contents outside the event journal.
A retained run can outlive the API. Its identity and queue receipt remain authoritative.

## Decision

Select one Go worker per daemon-backed coordinator. Inherit the locked file
description, verify the bundled executable, attach retained executions, and
commit recovery before opening admission. Keep synchronous projection callbacks
inside the originating transaction. Only the outer commit publishes its highest
sequence per Task. Savepoint rollback discards pending notifications.

Use a private HTTP stream over a Unix socket for sequence numbers. Register
before reading the committed head. After readiness the gateway takes another
snapshot and forwards strictly newer sequences. Each subscriber retains one
pending head. The first change can leave immediately and a burst can arm a
single trailing timer. On disconnect close the stream and recover through
the authenticated snapshot and changes endpoints.

Keep the provider SDKs, shared display renderer, HTTP admission and browser
wire contract in TypeScript. The Go worker also handles the existing Task
command channel, session storage and validation, catalog mutations, file
metadata, push subscriptions and mediated Task reads. Keep the independent
routine host, direct HTTP experiment and optional raw event reader separate.

## Options and rationale

The local TypeScript hub is efficient but requires the coordinator to publish
after a separate writer commits. The extra Rust cursor reader requires repeated
SQLite reads and a listener lifecycle per installation. Publishing from the
writer eliminates both for this stream. Go still incurs command serialization,
SQLite driver costs and another process. Faster builds and lower CPU are
separate hypotheses to measure.

## Consequences

A slow reader can miss intermediate notifications. Sequence-based recovery
must return every durable display change. A missing worker or failed recovery
blocks startup. A mismatched private socket fails the subscription. Rollback
stops the current coordinator and resumes the previous release with the same
schema and lease. No second writer may take over while the worker is alive.

## Follow-up

The installed coordinator replaces the browser path in [0019](0019-go-history-stream.md).
The separate diagnostic contract in [0018](0018-task-event-stream.md) remains.
Revisit
the boundary if command latency or resource usage outweighs the savings from
removing the history reader.

## References

- Implementation PRs: [#1166](https://github.com/incipienstation/palmagent/pull/1166)
- Tests: [Recovery and rollback](../../apps/server/tests/integration/native-task-owner.test.ts), [Private and public reads](../../apps/server/tests/integration/native-task-usage.test.ts), [Browser SSE](../../apps/server/tests/integration/http.test.ts), [Commit publication](../../apps/task-watch/internal/owner/hub_test.go)
- Discussion and other evidence: [Ownership and rollback](../RUST-MIGRATION.md#tasks-ownership), [Local verification](../performance/task-stream.md#optional-go-api)
