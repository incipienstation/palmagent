# 0018. Stream committed project Task events over a private socket

- Date: 2026-12-24
- Status: Superseded
- Implementation: Implemented
- Adopted via: [#1153](https://github.com/incipienstation/palmagent/pull/1153) on [2026-12-24](https://github.com/incipienstation/palmagent/commit/49f7754361e1858758d3f296c576d7bffb1b0b94)
- Implementation review: [The optional reader binds the Task event service to an owner-only Unix socket in a private directory.](https://github.com/incipienstation/palmagent/blob/49f7754361e1858758d3f296c576d7bffb1b0b94/apps/palmagent-runtime/src/composition/task_stream.rs#L17-L44)
- Superseded by: [0022](0022-go-diagnostic-reader.md)

## Question and constraints

A subscriber needs to catch up and follow bursts of events across process restarts.
The Tasks owner must keep its lock, transaction and projection ordering. A slow reader
must release SQLite snapshots promptly. [ADR 0005](0005-separate-assistant-conversations.md)
keeps Pinky history separate. [ADR 0015](0015-execution-file-inputs.md) leaves general
files in private storage. The reader must never open file references.

## Decision

Use a versioned Protobuf server stream over an owner-only Unix socket. A separately
invoked Rust reader returns ordered pages for one project Task. A Go subscriber
can resume from the last sequence it consumed. Reading, cancelling and replaying
leave execution and delivery state untouched. Retain existing public and control
transports, including the synchronous handoff during projection writes.

## Options and rationale

HTTP with newline-delimited JSON can reuse the current HTTP stack. A private binary
protocol would require custom framing and flow control. Generated clients and
streaming flow control justify testing gRPC on this boundary. The durable cursor
remains an application contract across all three options.

## Consequences

The optional build adds a compiler for the schema, generated bindings and transport
dependencies. Live followers poll committed state and occupy bounded reader slots.
The subscription exposes sensitive event content to the installation owner.

## Follow-up

ADR [0022](0022-go-diagnostic-reader.md) retains the private gRPC contract and replaces the Rust reader
with a Go reader that wakes on database changes.

## References

- Implementation PRs: [#1153](https://github.com/incipienstation/palmagent/pull/1153)
- Tests: [Rust to Go replay, cancellation and isolation](https://github.com/incipienstation/palmagent/blob/49f7754361e1858758d3f296c576d7bffb1b0b94/apps/task-watch/tests/contract.py), [Transport comparison](https://github.com/incipienstation/palmagent/blob/49f7754361e1858758d3f296c576d7bffb1b0b94/apps/task-watch/transport_test.go)
- Discussion and other evidence: [Run the Task stream](../performance/task-stream.md)
