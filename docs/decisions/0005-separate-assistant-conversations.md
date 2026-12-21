# 0005. Keep Pinky history separate from project Tasks

- Date: 2026-12-06
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1069](https://github.com/incipienstation/palmagent/pull/1069) on [2026-12-18](https://github.com/incipienstation/palmagent/commit/aa8563ba7e024aa81bb3a86b5066fc3b5d855c79)
- Implementation review: [The main chat searches only Pinky rooms across both stores](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/tasks/application/use-cases/task-service.ts#L273-L297)

## Question and constraints

People ask Pinky general questions and use it to find work across projects. Starting a
conversation should require zero registered Spaces. Project task lists should reflect
work done in those projects.

## Decision

Keep Pinky conversations separate from project Tasks. Open one ongoing main chat
and reuse its identity, workspace and history on return. Each new room has its own URL and
working directory. [Pinky storage](../../apps/server/src/composition/pinky.ts) owns
its events and attachments.
Existing links still open the room that owns the exchange.

[Message search](../../apps/server/src/modules/tasks/application/use-cases/task-service.ts)
looks only in Pinky rooms, including earlier ones in the project database. The user
can see up to 20 matches. Brain can request up to six as reference text during an
active turn. The separate Space and Task index supplies project context.

## Options and rationale

The first experiment created a project task for each assistant discussion. That coupled
conversation ownership, working directory and history to a single project. A separate
conversation store allows a thread to span projects and survive changes to their membership.
It also lets Pinky reuse the agent execution and transcript code.

## Consequences

A single entry point removes the need to choose a thread. A short follow-up can still
match several earlier requests. A quote, a search or a clarification can identify the
intended exchange. Backups need both stores while earlier transcripts remain in place.

## Follow-up

[#905](https://github.com/incipienstation/palmagent/pull/905) separated storage while users still chose individual threads.
[#913](https://github.com/incipienstation/palmagent/pull/913) added a persistent home.
[#1069](https://github.com/incipienstation/palmagent/pull/1069) removed the picker and routed the old new-chat link to that home
without merging transcripts. [ADR 0007](0007-pinky-codex-history.md)
covers provider history. [Brain](0011-pinky-brain.md) can look up earlier messages.
[Reminders](0008-deliver-reminders-in-their-conversation.md) and
[pending decisions](0012-pinky-worker-decisions.md) stay in their original rooms.

## References

- Implementation PRs: [#905](https://github.com/incipienstation/palmagent/pull/905), [#913](https://github.com/incipienstation/palmagent/pull/913), [#1069](https://github.com/incipienstation/palmagent/pull/1069)
- Tests: [Home reuse, zero Spaces and exclusion of ordinary Tasks from recall](../../apps/server/tests/integration/http.test.ts), [One chat and legacy links](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
