# 0027. Authorize committed reads in the Go gateway

- Date: 2026-12-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1189](https://github.com/incipienstation/palmagent/pull/1189) on [2026-12-30](https://github.com/incipienstation/palmagent/commit/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af)
- Implementation review: [The gateway reads session and project scope in the data snapshot and delegates a request that needs an activity write or repair](https://github.com/incipienstation/palmagent/blob/8e4505f5ad1b1d950d29739c83ddc1f2b794b8af/apps/task-watch/internal/owner/public_reads.go#L100-L148)
- Supersedes: [0021](0021-go-task-gateway.md)

## Question and constraints

Under [0021](0021-go-task-gateway.md), requests went through a private
feature listener for initial authentication. A synchronous provider callback could
delay a browser trying to read a projection that has already committed.
Session revocation, expiry, activity refresh, response headers, private
route isolation and [separate Pinky history](0005-separate-assistant-conversations.md)
must keep their existing meaning.

## Decision

Retain the leased Go writer, rendering on the write connection and the
outer commit boundary. Register each live subscriber before rechecking
the committed head. Deliver an available cursor immediately and retain
only the newest pending head while the writer is blocked. Recheck the
session at delivery, expiry and database changes. The browser reads one
change page at a time and pins continuation pages to the first response.

Allow the installed gateway to answer a defined set of GETs directly.
Reconstruct parameters from the public route. Check a recently active
session where authentication is enabled, project scope where applicable,
and the requested data in one read-only snapshot. Preserve the configured
content policy, version and private response headers. Cover project
Task lists and details, projected history, changes, steps, activity details,
usage and Routine reads. Exclude Pinky from project lists and return only
the public queue fields. Keep the same validation of versioned display
envelopes and leave provider payloads opaque.

Delegate requests needing session updates, login, repair, other formats
or further validation to the private feature listener. It authenticates
again before answering. Continue to use that listener for the initial SSE
snapshot, mutations, upgrade negotiation and provider-specific behavior.
Never expose a private reader operation as an arbitrary public path.

## Options and rationale

Keeping every read on the coordinator preserves a single middleware path
but serializes unrelated work. A separate public listener introduces a
second ingress configuration and failure lifecycle. The existing gateway
already has the authenticated stream and a committed snapshot reader.

## Consequences

This adds an authentication and header parity obligation. Test expiry,
logout, ambiguous cookies, malformed parameters, origin isolation and
unavailable projections against both paths. Direct responses bypass
coordinator HTTP timing. Preserve the mediated path for recovery and roll
back the gateway and coordinator together.

## Follow-up

[0030](0030-project-retained-executions.md) moves canonical session activity
refresh and initial Task stream snapshots to Go.
[0031](0031-share-task-metadata.md) moves canonical browser subscriptions
to the gateway. The coordinator still handles login, legacy requests and
the shared feed of metadata and provider changes.

This decision replaces [0021](0021-go-task-gateway.md) for routing
and retains its writer and delivery guarantees. Expand the direct route
list only with parity evidence. Revisit the split if authorization starts
depending on state outside the snapshot.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170), [#1173](https://github.com/incipienstation/palmagent/pull/1173), [#1175](https://github.com/incipienstation/palmagent/pull/1175), [#1189](https://github.com/incipienstation/palmagent/pull/1189)
- Tests: [Authorization and route parity](../../apps/server/tests/integration/http.test.ts), [Subscriber backpressure](../../apps/task-watch/internal/owner/hub_test.go), [Committed pagination](../../apps/web/tests/e2e/conversation-pagination.spec.ts)
- Discussion and other evidence: [Task read ownership](../RUST-MIGRATION.md#tasks-ownership)
