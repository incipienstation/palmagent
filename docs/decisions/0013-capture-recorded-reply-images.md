# 0013. Capture reply images from recorded output links

- Date: 2026-12-21
- Status: Proposed
- Implementation: Implemented
- Review question: Should saved assistant output links authorize capture within the checked export root without prior image inspection?

## Question and constraints

Reply images may be regenerated after inspection, never inspected, or animated while
the inspection tool returns only a still frame. Pinky workers also run outside their
conversation's workspace. Delivery must preserve the linked output without requiring
an extra agent command, and browser requests must not grant arbitrary file access.

## Decision

Use a recorded assistant reply or completed worker result to identify exported images
for capture. On Linux, permit exact local links under `/mnt/data/` after checking the
canonical path, opened file, application-user ownership, single hard link, regular-file
status, supported raster type and size limit. Do not require matching bytes from a
previous inspection or a separately retained provider transcript.

Capture images before publishing replies, using the existing attachment retention and
per-message path identity. For Pinky, capture completed worker result links using that
worker's workspace, allowed directories and session identity before releasing the worker
or asking Brain to compose a reply. Resolve the reply's links from those conversation-owned
copies using the worker ID, then retain the normal per-message capture.

## Options and rationale

Requiring inspection-byte equality rejects valid regenerated images and animations.
Requiring explicit attachment commands shifts ordinary delivery work to every agent.
Reading arbitrary browser-supplied paths would expand authority beyond the recorded reply.
The saved output link provides a durable delivery boundary while existing filesystem,
media and attachment checks still constrain capture.

## Consequences

The source must remain available until capture succeeds. Failed capture leaves the reply
readable, and opening its preview can retry. A copied image follows attachment retention;
it is not a permanent backup. Existing replies can capture remaining exported files on view.

This trusts recorded assistant links as intentional exports within the supported output
root. Revisit the root and ownership policy if workers use a separate OS user, remote
filesystem or shared export directory across untrusted accounts. HTML and arbitrary file
previews retain their existing directory boundaries.

## Follow-up

Public maintainer review remains pending. The implementation covers local reply images
and completed Pinky worker results; remote worker filesystems remain outside this scope.

## References

- Implementation PRs: [#1104](https://github.com/incipienstation/palmagent/pull/1104).
- Tests: [Export capture, path rejection and restart retention](../../apps/server/tests/integration/shared-session.test.ts), [Pinky worker handoff before cleanup](../../apps/server/tests/integration/http.test.ts).
- Discussion and other evidence: [Conversation previews](../USER-GUIDE.md#conversation-previews).
