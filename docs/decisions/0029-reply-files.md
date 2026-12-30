# 0029. Retain linked file exports with the reply

- Date: 2026-12-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1194](https://github.com/incipienstation/palmagent/pull/1194) on [2026-12-30](https://github.com/incipienstation/palmagent/commit/6818026bba82107896736c9c6f1dd6d276b50612)
- Implementation review: [The Task service matches the stored reply link before inspecting or downloading a copy keyed by message or worker run and path](https://github.com/incipienstation/palmagent/blob/6818026bba82107896736c9c6f1dd6d276b50612/apps/server/src/modules/tasks/application/use-cases/task-service.ts#L122-L150)

## Question and constraints

A report can disappear with its workspace or be replaced by a later answer. A browser
path alone cannot authorize access to a host file. Keep line references useful for current
source, preserve attachment retention and let the reader decide when to save a copy.

## Decision

Extend the recorded-link rule from [0013](0013-capture-recorded-reply-images.md) to
general files. Match the decoded Markdown destination in the stored assistant message
for the conversation. Capture session outputs, Linux exports under `/mnt/data/`, workspace
documents and archives, and completed worker outputs before releasing their source.
Use the worker's directories and run identity when a Pinky answer relays a worker result.

Validate the resolved path and opened regular file, size, ownership and link count on Linux.
Store the bytes in private attachment storage. Keep the existing owner and transaction for
the attachment index under [0025](0025-backend-ownership.md). Identify each copy by
conversation, message or worker run, and path. Check the reviewed revision on download.
Render PDF pages on a canvas. Keep ordinary source references live and preserve the
[isolated HTML viewer](0024-sandbox-html-links.md).

## Options and rationale

Resolving a path on every click loses a report after cleanup. Granting access to an entire
export directory lets callers request unrelated files. Retaining every source reference
would consume the attachment budget and freeze code that readers expect to inspect live.

## Consequences

Saved outputs consume the attachment quota and follow archival retention. A failed capture
leaves the reply readable. A later attempt can only save the bytes that still exist then.
The shared export directory assumes trusted producers under one application account.
Ownership checks alone cannot establish which task wrote a file.

## Follow-up

Revisit export isolation before supporting mutually untrusted producers on one host.

## References

- Implementation PRs: [#1194](https://github.com/incipienstation/palmagent/pull/1194).
- Tests: [Reply retention and access](../../apps/server/tests/integration/shared-session.test.ts), [Worker cleanup](../../apps/server/tests/integration/http.test.ts), [File viewer](../../apps/web/tests/e2e/image-rendering.spec.ts).
- Discussion and other evidence: [Conversation previews](../USER-GUIDE.md#conversation-previews).
