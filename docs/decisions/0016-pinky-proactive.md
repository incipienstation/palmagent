# 0016. Run background reviews whenever Pinky is enabled

- Date: 2026-12-24
- Status: Superseded
- Implementation: Implemented
- Adopted via: [#1145](https://github.com/incipienstation/palmagent/pull/1145) on [2026-12-24](https://github.com/incipienstation/palmagent/commit/a624561c6be0f0c47fde426d407069e2a9f2d7cd)
- Implementation review: [The server gates inference on the assistant switch and changed activity or a due check. It rejects stale results before posting and persists the next model-requested wakeup.](https://github.com/incipienstation/palmagent/blob/a624561c6be0f0c47fde426d407069e2a9f2d7cd/apps/server/src/composition/pinky-memory.ts#L51-L103)
- Supersedes: [0014](0014-pinky-memory.md)
- Superseded by: [0017](0017-pinky-memory-switch.md)

## Question and constraints

A browser-only setting cannot reliably stop a background process. Requiring a
second choice for project ideas also splits responsibility for noticing work
between fixed messages and an optional model. Users should be able to enable
Pinky once and trust that it can decide when a message is useful.

## Decision

Store the Experimental Pinky switch alongside the private memory store. Migrate a
previously enabled browser only while the server has no choice. The first activation
opens the main conversation if needed. Turning off Pinky cancels pending reviews
and clears their wakeup. User reminders and accepted jobs retain their own delivery
and permission rules under [0008](0008-deliver-reminders-in-their-conversation.md)
and [0012](0012-pinky-worker-decisions.md).

Give the [Brain](0011-pinky-brain.md) a bounded snapshot of project activity,
recent conversation and completed results. It chooses silence, a later check or
a message referencing up to three projects. The host validates the decision,
rechecks the snapshot and generates the links. Save a deferred check in SQLite
and reserve an hourly interval before inference. The provider may see data from
several Spaces. A review cannot execute work or grant permissions.

Keep the bounded memory and its provenance, deletion, replacement and retrieval
rules from [0014](0014-pinky-memory.md). Pausing memory stops recall and new notes.
A background review can still use current activity. The assistant switch and
hourly limit replace the separate opt-in and daily schedule in that decision.

## Options and rationale

Keeping a per-browser switch leaves the server unable to distinguish a closed
browser from a disabled assistant. Keeping a separate switch for background model
usage makes the feature easy to miss. Fixed reminders for task states cannot weigh
the conversation or decide that no interruption is needed.

## Consequences

The switch affects all devices. An enabled installation can spend provider quota
even while the browser is closed. Only changed inputs or a due check justify a
review. An interrupted or stale inference can delay the next attempt by an hour.
Background checks use the latest explicit Brain selection or the chat account.
An unavailable provider never causes a silent account change.

## Follow-up

[0017](0017-pinky-memory-switch.md) keeps the installation switch, read-only
reviews and recheck budget. It replaces the independent memory pause. With Pinky
enabled, previous pauses no longer prevent saving or recall after an upgrade.

[Browser migration](../../apps/web/src/pinky-preference.ts) only initializes an
unset installation. The [store](../../apps/server/src/modules/pinky/adapters/outbound/sqlite-memory.ts)
preserves an explicit off across reconnects and restarts. Revisit the budget if
repeated changes create too many interruptions.

## References

- Implementation PRs: [#1145](https://github.com/incipienstation/palmagent/pull/1145)
- Tests: [Activation, cancellation, deferred review and decision receipts](../../apps/server/tests/integration/http.test.ts), [Browser migration, account selection and draft continuity](../../apps/web/tests/e2e/new-chat.spec.ts)
- [User controls](../USER-GUIDE.md#pinky-experimental)
