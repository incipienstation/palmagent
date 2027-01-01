# 0010. Pinky’s original same-run delivery and recovery

- Date: 2026-12-15
- Status: Superseded
- Implementation: Implemented
- Adopted via: [#991](https://github.com/incipienstation/palmagent/pull/991) on [2026-12-15](https://github.com/incipienstation/palmagent/commit/32a783f69164fcdbad4c7acb5ce02d8218f7eede)
- Implementation review: [The original provider continued in the same run after promising a follow-up](https://github.com/incipienstation/palmagent/blob/32a783f69164fcdbad4c7acb5ce02d8218f7eede/apps/server/src/modules/tasks/domain/pinky-harness.ts#L20-L22)
- Superseded by: [0011](0011-pinky-brain.md)

## Question and constraints

A status lookup can take longer than accepting a new assignment. Posting the same acknowledgment
after a fixed delay interrupts both conversations. How can the agent decide whether to promise
a follow-up, and keep that promise through a compatible application update?

## Decision

[#991](https://github.com/incipienstation/palmagent/pull/991) let the active provider answer directly or call `begin_background_work`
with its own acknowledgment and continue in the same run. Palmagent owned the instructions,
tools, history and delivery. The run occupied the conversation until it settled.

For an independent execution, the release that admitted the run started the provider and its
[Pinky tool](https://github.com/incipienstation/palmagent/blob/97ae9b9a2463bbef8a527dc52dfa1858b2ca43de/apps/server/src/bootstrap/pinky-agent.ts). Before returning to the model,
the tool committed a receipt and a `pinky_background` event together in the
[execution journal](../../apps/server/src/modules/agents/adapters/outbound/execution-store.ts).
An in-process provider used the local conversation owner directly.

## Options and rationale

Elapsed time measures latency and reveals little about the user's intent. A second model call
to classify every message would also delay simple answers. Giving the active model an explicit
action uses the context it already has and makes its promise recoverable before the work ends.

## Consequences

A device may receive the acknowledgment and final answer together if it reconnects after the run.
A missing provider result or lost local execution can be reported as unconfirmed. Device push
requires a subscription. Physical host loss and incompatible upgrades have different recovery
requirements from a compatible application replacement.

## Follow-up

Since [#1003](https://github.com/incipienstation/palmagent/pull/1003), [every new chat turn](../../apps/server/src/modules/tasks/domain/pinky-harness.ts)
uses [Brain](0011-pinky-brain.md), including turns from older clients in existing rooms.
Brain has no `begin_background_work` tool. A provider failure cannot activate the old path.

A compatible update can still [reattach](../../apps/server/src/modules/tasks/application/use-cases/task-execution.ts)
to an earlier execution. The [conversation owner](../../apps/server/src/modules/tasks/application/use-cases/task-service.ts)
deduplicates the acknowledgment using `pinky-note:working:<runId>`. It keeps the original
answer or posts a failed or unconfirmed outcome. Recovery never submits that work to the new queue.
Check for outstanding executions and receipts before removing this compatibility path.

## References

- Implementation PRs: [#991](https://github.com/incipienstation/palmagent/pull/991), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Same-run acknowledgment, offline journal replay and lost execution handling](../../apps/server/tests/integration/http.test.ts)
- [Earlier timer-based acknowledgment](https://github.com/incipienstation/palmagent/pull/989)
- [Pinky conversation ownership](0005-separate-assistant-conversations.md)
- [Task owner and view lifecycle](../TASK_RUNTIME.md)
