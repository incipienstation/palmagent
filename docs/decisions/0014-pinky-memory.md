# 0014. Keep a bounded memory across Pinky conversations

- Date: 2026-12-21
- Status: Superseded
- Implementation: Implemented
- Adopted via: [#1112](https://github.com/incipienstation/palmagent/pull/1112) on [2026-12-21](https://github.com/incipienstation/palmagent/commit/033de3a0af7281583f614cdf46267bd25ba87c9b)
- Implementation review: [Chat and project reviews share one memory store. A background inference requires separate consent, changed activity and a quota reservation.](https://github.com/incipienstation/palmagent/blob/033de3a0af7281583f614cdf46267bd25ba87c9b/apps/server/src/composition/pinky-memory.ts#L29-L71)
- Superseded by: [0016](0016-pinky-proactive.md)

## Question and constraints

How can Pinky reuse a decision made months earlier when the user paraphrases it,
switches accounts or starts a new conversation? Saved context must never authorize
work. The user needs to see and correct what Pinky remembers.

## Decision

Pinky owns [one private store](../../apps/server/src/modules/pinky/adapters/outbound/sqlite-memory.ts).
The selected [Brain](0011-pinky-brain.md) matches up to 48 short notes by meaning.
The model identifies equivalent topics, corrections and notes to forget. Chat writes
go through the conversation owner, which checks the active run, message key, exact
user quote and any named Space. The store replaces notes together, rejects stale IDs
and records a receipt per call. Forgetting or pausing fences off earlier writes.

A separate opt-in lets the server [review recent work](../../apps/server/src/composition/pinky-memory.ts)
with a selected Brain at most once per day. Only a suggestion and a short fact quoted
from completed work can leave that inference. The server constructs the task link,
checks the profile and settings again and deduplicates the message in the main chat.
A worker fact cannot overwrite a user note. The review has no worker, permission,
reminder or workspace tools.

## Options and rationale

Literal transcript search can miss paraphrases. An embedding index would add another
model, persistence format and deletion path. A small catalog allows the current model
to interpret every saved topic in one chat inference. The limit bounds context cost
and avoids silently evicting user decisions.

## Consequences

Each selected Brain sees all enabled notes, including those from other Spaces.
Space names qualify meaning and can become stale after a rename. A matching quote
proves provenance. The user may still need to correct a model's interpretation.
Forgetting removes the active note. Source messages and execution history retain
their own lifetimes. Reserving quota before a review prevents duplicate calls after
an update and may delay a retry by a day.

## Follow-up

[0016](0016-pinky-proactive.md) retains the bounded memory contract and replaces
the separate background opt-in and daily review schedule. The Experimental
Pinky switch now controls automatic reviews. Turning off long-term memory
continues to pause saving and recall.

Revisit retrieval if the note limit or prompt cost regularly interferes with work.
[Reply language](0009-remember-pinky-reply-language.md) and
[worker approvals](0012-pinky-worker-decisions.md) retain their existing ownership.

## References

- Implementation PRs: [#1112](https://github.com/incipienstation/palmagent/pull/1112)
- Tests: [Cross-room changes, retry, research consent and restart](../../apps/server/tests/integration/http.test.ts), [Forget confirmation and draft continuity](../../apps/web/tests/e2e/new-chat.spec.ts)
- [User controls](../USER-GUIDE.md#pinky-experimental)
