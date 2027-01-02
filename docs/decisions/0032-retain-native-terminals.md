# 0032. Run retained terminal hosts in Rust

- Date: 2027-01-01
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1238](https://github.com/incipienstation/palmagent/pull/1238) on [2027-01-01](https://github.com/incipienstation/palmagent/commit/6cefd0ce4b7b3f13343e99e7bf6e03c62ab768e7)
- Implementation review: [The retained host binds the private socket, starts the PTY and verifies its registry claim before publishing readiness and serving viewers](https://github.com/incipienstation/palmagent/blob/6cefd0ce4b7b3f13343e99e7bf6e03c62ab768e7/apps/palmagent-runtime/src/modules/terminals/adapters/outbound/host.rs#L339-L376)

## Question and constraints

A shell has a lifetime independent of its browser and API. Each terminal
previously needed a Node process, PTY binding and screen serializer. An API
update must leave the process, current writer and screen available.

Preserve the [retained host boundary](0025-backend-ownership.md), the
[wire contract](../../packages/shared/src/terminals.ts) and the existing
registry reservation. Keep browser tickets, origin checks and WebSocket
handling in the coordinator.

## Decision

Select the Rust terminal host when the pinned release advertises
`terminalHost: 1` and a compatible application runtime. Reject an unknown
capability. Releases without the field keep their Node entry point.
The Rust process claims the terminal under the existing registry transaction,
owns the login shell PTY and emulator, and publishes readiness after binding
the private socket. One event loop orders output, resize, snapshots and writer
transfers. Discard stale writer epochs. Bound input and slow viewer queues.

## Options and rationale

Moving only the PTY would retain a separate emulator process and require a
new protocol for cursor queries and output ordering. Hosting shells inside
the replaceable web process would tie working terminals to API updates.
The daemon already knows the retained release and process identity.

## Consequences

Two host implementations must interoperate with the same viewers through
the compatibility window. Emulators can differ in escape sequence support,
line wrapping and Unicode widths. Test both normal and alternate screens,
scrollback, split UTF-8, cursor reports and real PTY transfer. Screen contents
remain in memory for the life of the host. When performance sharing is
enabled, send only the [bounded measurements](../TELEMETRY.md) to the
private application socket. Preserve the actual host release identity.

## Follow-up

[0034](0034-go-application-services.md) changes the public WebSocket owner
to the Go gateway. The coordinator checks registry state when issuing a ticket.
PTY lifetime, screen state and writer arbitration stay with the retained host.

Keep the compatibility launcher and its dependencies while older supervisors
or systemd installations can select them. Rollback changes the host selected
for new reservations. Never replace a running shell to change implementations.

## References

- Implementation PRs: [#1238](https://github.com/incipienstation/palmagent/pull/1238)
- Tests: [Live daemon and shell](../../apps/server/tests/integration/native-script-runtime.test.ts), [Screen restoration](../../apps/palmagent-runtime/src/modules/terminals/adapters/outbound/screen.rs)
- Discussion and other evidence: [Terminal installation](../terminals.md#installation-and-scope), [Host measurements](../performance/backend-stream.md#retained-shell-host)
