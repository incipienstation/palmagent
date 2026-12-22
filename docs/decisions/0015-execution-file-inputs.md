# 0015. Keep general file bodies outside the execution journal

- Date: 2026-12-22
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1121](https://github.com/incipienstation/palmagent/pull/1121) on [2026-12-22](https://github.com/incipienstation/palmagent/commit/c50a12a68bb160f74ebd50aee2d3cfaeb209c666)
- Implementation review: [New local launches pin general files before the SQLite transaction and store their references in launch_inputs](https://github.com/incipienstation/palmagent/blob/c50a12a68bb160f74ebd50aee2d3cfaeb209c666/apps/server/src/modules/agents/adapters/outbound/execution-store.ts#L154-L185)

## Question and constraints

A large file can hold the same SQLite writer needed for unrelated events.
Tasks owns the original, its access checks and retention. An admitted execution
must survive API replacement and the loss of the original directory entry.
Existing workers remain pinned to their release.

## Decision

Before reserving a new execution, pin each general file in private execution
storage. Bind its digest to the execution ID and validate the bytes before
staging a separate copy for provider tools. Use the same representation for
commands to workers that advertise support. Retire pins after terminal state
commits. Retain the v1 descriptor, legacy input reader and command compatibility.

## Options and rationale

A BLOB still holds the shared writer for a file-sized copy. A bare path lets
retention break queued work. A hard link preserves the immutable inode through
unlink without copying bytes. A private binary copy supports separate volumes.

## Consequences

Backups need the whole execution directory. A pin can outlive the Task entry
until the execution ends. Moving execution to a different machine would require
a different delivery mechanism.

## Follow-up

Track migration and recovery under [session lifecycle](../SESSION-LIFECYCLE.md).
[ADR 0013](0013-capture-recorded-reply-images.md) continues to govern reply
images. This choice covers general files sent to local execution hosts.

## References

- Implementation PRs: [#1121](https://github.com/incipienstation/palmagent/pull/1121)
- Tests: [Execution recovery](../../apps/server/tests/integration/execution.test.ts), [Task attachment lifetime](../../apps/server/tests/integration/attachments.test.ts)
- Discussion and other evidence:
