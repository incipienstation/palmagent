# 0021. Serve live Task history from the Go gateway

- Date: 2026-12-24
- Status: Proposed
- Implementation: Partial
- Review question: Should the installed Task writer own rendering, the public listener and transcript delivery?

## Question and constraints

[0020](0020-go-task-owner.md) publishes only committed heads but transfers each
batch to a synchronous TypeScript renderer and each notification back through
another stream. A rollback must discard raw and display changes together.
Pinky remains isolated under [0005](0005-separate-assistant-conversations.md).
File bodies remain private under [0015](0015-execution-file-inputs.md).

## Decision

Keep one inherited lease and one writer. Render the unfinished conversation
block on the write connection. Preserve intermediate import revisions, activity
identities, detail references, tombstones and the outer commit boundary.
Bind loopback and the update handoff in Go. Send route requests to a private
TypeScript listener for initial authentication, validation and feature handling.
Subscribe to committed heads before checking the current head against the initial
snapshot. Push newer cursors directly, retaining one pending head per subscriber.
Recheck session validity on frames, expiry and database change notifications.

## Options and rationale

A TypeScript gateway can reuse shared rendering but requires two round trips on
append and a second subscription protocol. The Go gateway avoids these handoffs.
It adds a reverse proxy for ordinary routes and requires parity tests for rendering.

## Consequences

Slow clients recover from committed history on reconnect. Lost owner connections
terminate delivery. Login ceremonies and schema upgrades stay in TypeScript.
The source fallback remains available. A release rollback must switch the
coordinator and its bundled owner together after releasing the lease.

## Follow-up

This proposal replaces the gateway and rendering boundary in [0020](0020-go-task-owner.md).
Verify the merged writer, listener and replay tests before recording adoption.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170)
- Tests: [Authenticated cursor recovery](../../apps/server/tests/integration/http.test.ts), [Projection parity and rollback](../../apps/server/tests/integration/native-task-owner.test.ts), [Commit order](../../apps/task-watch/internal/owner/hub_test.go)
- Discussion and other evidence: [Installed authority](../RUST-MIGRATION.md)
