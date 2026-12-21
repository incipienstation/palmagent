# 0005. Give Pinky its own conversation history

- Date: 2026-12-06
- Status: Proposed
- Implementation: Implemented
- Review question: Keep separate storage and adopt one main chat with search across earlier conversations?

## Question and constraints

People ask Pinky general questions and use it to find work across projects. Starting a
conversation should require zero registered Spaces. Project task lists should reflect
work done in those projects.

## Decision

Give Pinky an independent history, URL namespace and working directory for each new
thread. Let it consult the registered Spaces and their tasks when answering. Keep the
existing session's provider account and permission settings for the turn.

## Options and rationale

The first experiment created a project task for each assistant discussion. That coupled
conversation ownership, working directory and history to a single project. A separate
conversation store allows a thread to span projects and survive changes to their membership.
It also lets Pinky reuse the agent execution and transcript code.

## Consequences

Readers can reopen earlier experimental threads from Pinky. Their original transcripts
stay in place for compatibility. New threads, events and attachments live in the assistant
store. Backups that retain conversation history must cover both stores.

## Follow-up

[#1069](https://github.com/incipienstation/palmagent/pull/1069) replaced the new-thread picker
with one ongoing chat and on-demand recall. Older URLs and stored conversations survive without a
storage migration. Review the original per-thread entry flow separately from store ownership.
[ADR 0007](0007-pinky-codex-history.md) covers provider history and [ADR 0011](0011-pinky-brain.md)
covers turn execution.

## References

- Implementation PRs: [#905](https://github.com/incipienstation/palmagent/pull/905), [#1069](https://github.com/incipienstation/palmagent/pull/1069)
- Tests: [Zero Spaces and isolation from Tasks](../../apps/server/tests/integration/http.test.ts), [One chat and legacy links](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
