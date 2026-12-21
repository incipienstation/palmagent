# 0013. Capture reply images from recorded output links

- Date: 2026-12-21
- Status: Proposed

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

## References

- Behavior: [Conversation previews](../USER-GUIDE.md#conversation-previews).
- Maintainer acceptance: pending public review.
- Implementation: task preview reader, task service and Pinky worker composition.
- Verification: shared-session image retention and Pinky worker handoff integration tests.
