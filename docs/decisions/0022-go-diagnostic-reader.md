# 0022. Wake the Go diagnostic reader on file changes

- Date: 2026-12-24
- Status: Proposed
- Implementation: Partial
- Review question: Should the optional diagnostic listener move into the Go client binary?

## Question and constraints

A diagnostic follower can run independently of the installed writer. It must
preserve opaque event bytes, exclude Pinky and avoid holding a read snapshot
while blocked on a consumer. Idle followers should perform no periodic reads.

## Decision

Use a separate `task-watch task-stream` process. Preserve the private Unix
socket, gRPC method, exclusive cursor and bounded replay from [0018](0018-task-event-stream.md).
Register Linux file notifications before replay. A database or journal change
wakes a reader. Only SQLite determines which rows are committed.

## Options and rationale

An in-process subscription couples diagnostics to the installed owner. Repeated
reads work with arbitrary writers but consume resources while idle. File events
support independent writers and retain the existing transport.

## Consequences

Unrelated writes can trigger a read. File events can coalesce and precede
commit visibility. Lost watches close the stream. Resume at the last consumed
sequence. The reader requires Linux and never reads referenced files.

## Follow-up

This proposal replaces the optional Rust server in [0018](0018-task-event-stream.md).
Review the merged contract and build graph before recording adoption.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170)
- Tests: [SQLite WAL replay and follow](../../apps/task-watch/tests/contract.py)
- Discussion and other evidence: [Local diagnostics](../performance/task-stream.md)
