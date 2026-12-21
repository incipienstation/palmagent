# 0006. Switch Pinky coding accounts between turns

- Date: 2026-12-06
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#915](https://github.com/incipienstation/palmagent/pull/915) on [2026-12-06](https://github.com/incipienstation/palmagent/commit/d96b4a47fac016d733bd9b63627a8883ed6e0fd5)
- Implementation review: [Switching accounts checks the current turn and clears the old session](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/tasks/application/use-cases/task-service.ts#L794-L823)

## Question and constraints

How can someone choose a different provider or account while keeping a Pinky conversation,
its reminders and its place in history? Each provider owns its native session and login profile.

## Decision

Allow an explicit change of coding provider or account in the same Pinky room. Check the
previous account and [wait for the chat turn and message queue to settle](../../packages/shared/src/task.ts).
[Save the new binding](../../apps/server/src/modules/tasks/application/use-cases/task-service.ts)
and clear the room's reference to the old native session. A provider change also resets
the model, effort and permissions to that provider's defaults.

Explain the context transfer in the picker. A new turn carries up to 12 recent visible
messages, each limited to 1,600 characters of text, plus
[quote references](../../apps/server/src/modules/tasks/domain/pinky-handoff.ts).
Brain follows the chat account by default. An explicit local Brain login on the
device stays independent of the coding account.

## Options and rationale

Starting another thread splits reminders and replies across conversations. Reusing a native
session identifier across accounts risks opening the wrong transcript. Keeping the thread
identity in Palmagent allows the next provider to start independently.

## Consequences

The chat, reminders and draft stay in place. A delegated job may still be running or
waiting for review when the user switches. Its saved coding profile and permissions
continue to apply. The next provider can receive prior conversation text. Explicit
quotes and [on-demand recall](0005-separate-assistant-conversations.md) can add context
beyond the recent excerpt. Revisit the disclosure if that scope expands.

## Follow-up

The original switch started a fresh native session. [ADR 0007](0007-pinky-codex-history.md)
and [ADR 0011](0011-pinky-brain.md) now separate inference from coding work.
[ADR 0012](0012-pinky-worker-decisions.md) binds pending requests to the job.
The accepted [Task pinning](0002-select-a-provider-account-at-task-start.md) and
[initial selection](0003-start-with-manual-provider-account-selection.md) rules still
apply to ordinary Tasks.

## References

- Implementation PRs: [#915](https://github.com/incipienstation/palmagent/pull/915), [#997](https://github.com/incipienstation/palmagent/pull/997), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Stale selections, profile changes and distinct Brain and worker accounts](../../apps/server/tests/integration/http.test.ts), [Switching accounts with a draft](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Worker inputs saved at delegation](../../apps/server/src/composition/pinky-brain.ts)
- [Pinky account controls](../USER-GUIDE.md#pinky-experimental)
