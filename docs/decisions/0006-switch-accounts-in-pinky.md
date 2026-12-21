# 0006. Allow manual provider changes in Pinky conversations

- Date: 2026-12-06
- Status: Proposed
- Implementation: Implemented
- Review question: Approve between-turn switches with bounded history while admitted jobs retain their account?

## Question and constraints

How can someone choose a different provider or account while keeping a Pinky conversation,
its reminders and its place in history? Each provider owns its native session and login profile.

## Decision

Offer an explicit account change between turns within the same Pinky thread. Start a fresh native
session in the selected profile on the next message. Carry over a bounded excerpt of recent
visible user and assistant text. Describe this transfer at the point of selection.

## Options and rationale

Starting another thread splits reminders and replies across conversations. Reusing a native
session identifier across accounts risks opening the wrong transcript. Keeping the thread
identity in Palmagent allows the next provider to start independently.

## Consequences

The full conversation stays available in Pinky. A switch requires a settled turn and message
queue so earlier submissions reach their intended account. Ordinary Tasks follow their existing
account selection policy. Revisit the size of the excerpt if longer conversations routinely
lose relevant context.

## Follow-up

[ADR 0007](0007-pinky-codex-history.md) describes temporary sessions. Under
[ADR 0011](0011-pinky-brain.md), Brain can have its own login. Switching the coding account affects
future work. [ADR 0012](0012-pinky-worker-decisions.md) keeps earlier decisions with their
admitted job.

## References

- Implementation PRs: [#915](https://github.com/incipienstation/palmagent/pull/915), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Stale selections, active turns and profile changes](../../apps/server/tests/integration/http.test.ts), [Switching accounts with a draft](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Provider accounts for ordinary Tasks](0002-select-a-provider-account-at-task-start.md)
- [Pinky conversation history](0005-separate-assistant-conversations.md)
