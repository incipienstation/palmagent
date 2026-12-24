# 0022. Wake the Go diagnostic reader on file changes

- Date: 2026-12-24
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1170](https://github.com/incipienstation/palmagent/pull/1170) on [2026-12-24](https://github.com/incipienstation/palmagent/commit/1afb6fa6a8721e3d2e07ee8a540b7aa85d2aa41b)
- Implementation review: [Followers install a file watch before replay, drain committed pages and wait for a change or cancellation.](https://github.com/incipienstation/palmagent/blob/1afb6fa6a8721e3d2e07ee8a540b7aa85d2aa41b/apps/task-watch/reader.go#L142-L187)
- Supersedes: [0018](0018-task-event-stream.md)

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

Reconnect from the last consumed sequence after losing a watch.
Keep the versioned transport from [0018](0018-task-event-stream.md).
Stopping the diagnostic leaves the installed writer and schema unchanged.

## References

- Implementation PRs: [#1170](https://github.com/incipienstation/palmagent/pull/1170)
- Tests: [SQLite WAL replay and follow](../../apps/task-watch/tests/contract.py)
- Discussion and other evidence: [Local diagnostics](../performance/task-stream.md)
