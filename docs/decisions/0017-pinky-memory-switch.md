# 0017. Tie long-term memory to the Pinky switch

- Date: 2026-12-24
- Status: Proposed
- Implementation: Planned
- Review question: Should the installation's Pinky switch govern memory even for an installation that previously paused it?

## Question and constraints

A separate pause can silently prevent Pinky from using preferences and decisions
across conversations. Removing the control alone would leave some installations
paused indefinitely. A person must still be able to see and delete individual
notes, and a late response must not restore a forgotten fact.

## Decision

Use the installation's Experimental Pinky switch for both saving and recall.
While Pinky is enabled, ignore the older memory pause even after an upgrade.
Keep existing notes and deletion receipts. Turning Pinky off preserves notes,
stops recall and fences off outstanding writes. Expose the effective state for
older clients reading it. Reject obsolete pause requests at the API boundary.

Retain the provenance checks, 48-note limit, replacement rules and deletion
behavior of [0014](0014-pinky-memory.md). Preserve the activation, hourly budget,
read-only background review and restart rules of [0016](0016-pinky-proactive.md).
A note grants no permission. [Language preferences](0009-remember-pinky-reply-language.md)
and [job approvals](0012-pinky-worker-decisions.md) keep their own lifecycles.

## Options and rationale

Keeping two switches would allow chat without recall but would require another
decision about setup. Keeping a hidden pause would give different behavior to
people using the same controls. One switch gives chat and background reviews
the same memory policy across devices.

## Consequences

After an upgrade, a previously paused installation with Pinky enabled can send
saved notes from multiple Spaces to the selected chat account again. The main
switch describes memory and background use. People can inspect and forget notes
in the main chat. Deleting a note leaves its original message intact.

## Follow-up

Check the upgrade path, cancellation and the old API request against the merged
implementation before replacing the earlier policy. Keep the legacy database
column readable for older builds on rollback.

## References

- Implementation PRs: [#1149](https://github.com/incipienstation/palmagent/pull/1149)
- Tests: [Upgrade, stale writes, recall and deletion](../../apps/server/tests/integration/http.test.ts), [Account controls, draft continuity and forgetting a note](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Pinky controls](../USER-GUIDE.md#pinky-experimental)
