# 0032. Run retained terminal hosts in Rust

- Date: 2027-01-01
- Status: Proposed
- Implementation: Planned
- Review question: Should a retained release select a Rust PTY and screen host while preserving the existing viewer and registry protocols?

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

Keep the compatibility launcher and its dependencies while older supervisors
or systemd installations can select them. Rollback changes the host selected
for new reservations. Never replace a running shell to change implementations.

## References

- Implementation PRs: [#1238](https://github.com/incipienstation/palmagent/pull/1238)
- Tests: [Live daemon and shell](../../apps/server/tests/integration/native-script-runtime.test.ts), [Screen restoration](../../apps/palmagent-runtime/src/modules/terminals/adapters/outbound/screen.rs)
- Discussion and other evidence: [Terminal installation](../terminals.md#installation-and-scope)
