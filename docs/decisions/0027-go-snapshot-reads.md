# 0027. Authorize committed reads in the Go gateway

- Date: 2026-12-30
- Status: Proposed
- Implementation: Planned
- Review question: May the gateway answer canonical reads directly when the same snapshot establishes session validity, scope and committed data?

## Question and constraints

[0021](0021-go-task-gateway.md) sends requests through a private feature
listener for initial authentication. A synchronous provider callback can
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

This proposal would replace [0021](0021-go-task-gateway.md) for routing
and retain its writer and delivery guarantees. Expand the direct route
list only with parity evidence. Revisit the split if authorization starts
depending on state outside the snapshot.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170), [#1173](https://github.com/incipienstation/palmagent/pull/1173), [#1175](https://github.com/incipienstation/palmagent/pull/1175), [#1189](https://github.com/incipienstation/palmagent/pull/1189)
- Tests: [Authorization and route parity](../../apps/server/tests/integration/http.test.ts), [Subscriber backpressure](../../apps/task-watch/internal/owner/hub_test.go), [Committed pagination](../../apps/web/tests/e2e/conversation-pagination.spec.ts)
- Discussion and other evidence: [Task read ownership](../RUST-MIGRATION.md#tasks-ownership)
