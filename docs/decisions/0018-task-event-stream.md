# 0018. Stream committed project Task events over a private socket

- Date: 2026-12-24
- Status: Proposed
- Implementation: Partial
- Review question: Should the opt-in Rust reader and Go subscriber establish the first internal gRPC contract for committed project Task events?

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

Keep the reader opt-in while measuring live latency, idle polling, replay throughput
and build costs. Decide separately whether to use it in the API or to move any
provider writes. Stop the reader to roll back. No schema conversion is needed.

## References

- Implementation PRs: [#1153](https://github.com/incipienstation/palmagent/pull/1153)
- Tests: [Rust to Go replay, cancellation and isolation](../../apps/task-watch/tests/contract.py), [Transport comparison](../../apps/task-watch/transport_test.go)
- Discussion and other evidence: [Run the Task stream](../performance/task-stream.md)
