# 0007. Keep Pinky conversation continuity outside Codex history

- Date: 2026-12-12
- Status: Proposed
- Implementation: Implemented
- Review question: Should temporary sessions cover both Brain inference and delegated Codex work?

## Question and constraints

Pinky already owns a conversation store and a working directory per thread. Starting a
persistent Codex session also adds that conversation to the account's session list.
How can Pinky keep using the selected account while owning the history the user returns to?

## Decision

Use the Pinky thread as the durable conversation. Start a temporary Codex thread for each
turn and wait for confirmation of temporary mode before sending the message. Rebuild context
from recent visible messages in that Pinky thread. Keep the chosen account, model,
permissions, selected skills and current Space index.

The execution host records temporary mode with the run. A reconnect reattaches to the same
run. Check the provider thread identity throughout the run and allow a fresh identity only
when a new turn starts.

## Options and rationale

Filtering a list in Palmagent leaves the saved Codex conversation available to other clients.
A separate login profile would require managing another copy of the account's credentials.
Temporary mode gives the account access to its existing configuration while Pinky controls
how much prior text each turn receives.

## Consequences

Pinky keeps its full conversation. Codex receives a bounded excerpt and the current input.
Earlier tool output, attachments and unquoted older messages can fall outside that excerpt.
Temporary threads cannot support native session handoff or manual context compaction.
Existing saved sessions stay in place. Ordinary tasks and other providers keep their
existing session policies. Revisit this choice if a provider offers a private, resumable
session namespace with the same account.

## Follow-up

[ADR 0011](0011-pinky-brain.md) introduced a separate
[CLI Brain adapter](../../apps/server/src/modules/pinky/adapters/outbound/cli-brain.ts) with ephemeral Codex
calls. The worker still checks temporary thread admission.
[#1069](https://github.com/incipienstation/palmagent/pull/1069) added on-demand recall from Pinky
history.

## References

- Implementation PRs: [#946](https://github.com/incipienstation/palmagent/pull/946), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Confirmation before sending temporary input](../../apps/server/tests/contracts/adapter-contracts.test.ts), [Restart with temporary mode](../../apps/server/tests/integration/execution.test.ts), [Provider isolation](../../apps/server/tests/modules/pinky/agent.test.ts)
- [Pinky conversation history](0005-separate-assistant-conversations.md)
- [Provider changes in Pinky](0006-switch-accounts-in-pinky.md)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
