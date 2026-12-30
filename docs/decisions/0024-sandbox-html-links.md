# 0024. Open recorded sandbox HTML links in the isolated viewer

- Date: 2026-12-30
- Status: Proposed
- Implementation: Planned
- Review question: May a saved assistant link authorize reading that specific HTML export on demand?

## Question and constraints

A reply can link to an existing HTML report outside the workspace. The file viewer
cannot open it. [ADR 0013](0013-capture-recorded-reply-images.md) authorizes exported
image capture and left HTML access unchanged. Interactive documents need isolation
and a deliberate action before scripts run.

## Decision

Open explicit `sandbox:` HTML links on selection in the existing sandboxed visualization
viewer. For Linux exports under `/mnt/data/`, require the exact decoded Markdown link
in the saved assistant reply for this task and message. Apply the image export checks
for canonical paths, ownership, regular files and link count, plus the visualization
extension and 5 MiB limit. Keep the existing response policy and opaque frame origin.

## Options and rationale

Adding the export root to the file viewer would also allow unrelated reads and
downloads. Requiring a new inline marker would strand existing links. Reading the
verified export through the visualization endpoint supports older replies and keeps
ordinary file access unchanged.

## Consequences

The file must still exist. Replacing it changes the next preview. This assumes the
same trusted local producer and application account as image exports. Revisit this
choice if untrusted accounts can replace exports or immutable reports are required.

## Follow-up

Review this narrow HTML exception separately from the image snapshots in ADR 0013.
Ordinary source links, downloads and inline marker permissions keep their current scope.

## References

- Implementation PRs: [#1188](https://github.com/incipienstation/palmagent/pull/1188).
- Tests: [Recorded link and file checks](../../apps/server/tests/integration/shared-session.test.ts), [Viewer activation and interaction](../../apps/web/tests/e2e/image-rendering.spec.ts).
- Discussion and other evidence: [Conversation previews](../USER-GUIDE.md#conversation-previews).
