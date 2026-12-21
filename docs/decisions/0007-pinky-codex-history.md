# 0007. Keep Pinky conversation continuity outside Codex history

- Date: 2026-12-12
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#946](https://github.com/incipienstation/palmagent/pull/946) on [2026-12-12](https://github.com/incipienstation/palmagent/commit/ed73af528faca9596858aeeca570d7adb20ea5c2)
- Implementation review: [The adapter withholds input until Codex confirms a temporary thread](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/agents/adapters/outbound/codex-interactive.ts#L115-L125)

## Question and constraints

Pinky already owns a conversation store and a working directory per thread. Starting a
persistent Codex session also adds that conversation to the account's session list.
How can Pinky keep using the selected account while owning the history the user returns to?

## Decision

Use Pinky as the durable conversation. Rebuild context from recent visible messages and
their quotes. Keep provider session IDs out of the handoff between reasoning and execution.

- For each inference the [Brain adapter](../../apps/server/src/modules/pinky/adapters/outbound/cli-brain.ts)
  runs Codex with `--ephemeral`. The Claude adapter uses `--no-session-persistence`.
- For a delegated Codex job the [worker manager](../../apps/server/src/composition/pinky-workers.ts)
  requests a temporary interactive thread. The [adapter](../../apps/server/src/modules/agents/adapters/outbound/codex-interactive.ts)
  waits for confirmation of temporary mode before sending user input. The worker receives
  the chosen profile, model, permissions, selected skills and Space index.

The execution host records temporary mode with the run. On a compatible update, reattach
to that execution and check its identity. A new job starts its own thread.

## Options and rationale

Filtering a list in Palmagent leaves the saved Codex conversation available to other clients.
A separate login profile would require managing another copy of the account's credentials.
Temporary mode gives the account access to its existing configuration while Pinky controls
how much prior text each turn receives.

## Consequences

Earlier tool output, attachments and unquoted older messages can fall outside the excerpt.
Temporary threads cannot support native handoff or manual context compaction. Existing
saved sessions stay in place. Ordinary Tasks and non-Codex workers keep their own session
policies. Revisit this choice if a provider offers a private, resumable session namespace
with the same account.

## Follow-up

The original design used one temporary Codex thread per chat turn. Under
[ADR 0011](0011-pinky-brain.md), each tool observation can lead to another inference
while a delegated worker keeps its own thread across [user decisions](0012-pinky-worker-decisions.md).
[#1069](https://github.com/incipienstation/palmagent/pull/1069) added on-demand recall from [Pinky history](0005-separate-assistant-conversations.md)
without resuming a provider transcript.

## References

- Implementation PRs: [#946](https://github.com/incipienstation/palmagent/pull/946), [#995](https://github.com/incipienstation/palmagent/pull/995), [#997](https://github.com/incipienstation/palmagent/pull/997), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Confirmation before sending temporary input](../../apps/server/tests/contracts/adapter-contracts.test.ts), [Restart with temporary mode](../../apps/server/tests/integration/execution.test.ts), [Temporary CLI flags and separate profiles](../../apps/server/tests/modules/pinky/agent.test.ts), [Fresh turn without a resume ID and ordinary Task history](../../apps/server/tests/integration/http.test.ts)
- [Provider changes in Pinky](0006-switch-accounts-in-pinky.md)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
