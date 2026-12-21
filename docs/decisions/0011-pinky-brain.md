# 0011. Use a provider-independent Brain for new Pinky turns

- Date: 2026-12-15
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1003](https://github.com/incipienstation/palmagent/pull/1003) on [2026-12-16](https://github.com/incipienstation/palmagent/commit/9d4f47db9ea4bac5c620c1b78052a85eb624b609)
- Implementation review: [Every new Pinky turn requires a Brain and only older executions reattach without one](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/tasks/domain/pinky-harness.ts#L4-L16)
- Supersedes: [0010](0010-pinky-agent-delivery.md)

## Question and constraints

How can a conversation change reasoning providers between requests and still follow
up on work accepted earlier? Existing CLI sessions can combine reasoning, tool use
and execution in a single run. Moving that session between accounts would couple
pending work to the previous login and its transcript.

## Decision

Pinky owns each room, its events, tool permissions, receipts and delivery. A Brain
receives a snapshot and a cancellation signal and returns one decision. Bind the
provider, profile and model at composition time. Keep the same Brain through a
turn's tool calls. Pass only the selected visible context and observations. Keep
native session handles, profile paths and provider output formats in adapters.

Route each new chat turn through Brain, including turns in older rooms. The
[decision loop](../../apps/server/src/modules/pinky/application/use-cases/pinky-agent.ts)
can reply, clarify, call a tool or delegate. On delegation, save the decision in the journal
and the assignment in the [job queue](../../apps/server/src/modules/pinky/adapters/outbound/sqlite-jobs.ts)
before posting the acknowledgment. The room can then accept another turn. The job
may still need [user review](0012-pinky-worker-decisions.md) before launch.

The [chat host](../../apps/server/src/composition/pinky-brain.ts) gives Brain attachment
and skill names. The worker receives the actual inputs, coding profile and permissions saved
with the assignment. A worker result enters as a separate event with no tools or authority
to delegate again. Only a scheduled wakeup can request a later check or remain silent.
[Reminder commands and timer delivery](0008-deliver-reminders-in-their-conversation.md)
use the scheduler directly.

## Options and rationale

A shared provider session makes a long assignment occupy the conversation. A
provider-specific stream also makes the next adapter reproduce the first one's
protocol. One decision per inference costs a new CLI invocation after each tool
call but allows a different implementation to resume from a recorded observation.

## Consequences

The device can select a local Codex or Claude login. A missing selection defaults to the
chat account. An unsupported chat provider requires an explicit supported login. A failed
inference ends the chat turn without switching accounts.

The [journal](../../apps/server/src/modules/pinky/adapters/outbound/sqlite-journal.ts)
uses the room and event IDs to recover recorded decisions and tool observations. A crash between
a side effect and its receipt can repeat the effect. Tools need stable request identities.
The job ID is the original run ID. The queue gives the worker a separate execution ID.

After a compatible update the [worker manager](../../apps/server/src/composition/pinky-workers.ts)
reattaches to that independent execution without resending its inputs. An uncertain launch
or a lost execution can yield an unconfirmed result. If Brain cannot compose the follow-up,
the manager can still deliver a completed worker summary. The room deduplicates delivery
using `pinky-note:worker:<jobId>` and quotes the original request.

## Follow-up

[#995](https://github.com/incipienstation/palmagent/pull/995) simulated delivery in a
standalone preview. [#997](https://github.com/incipienstation/palmagent/pull/997) introduced
opt-in delegation. [#1003](https://github.com/incipienstation/palmagent/pull/1003) removed
the opt-out and replaced [ADR 0010](0010-pinky-agent-delivery.md) for new turns. Let runs
already admitted under that decision finish through the earlier recovery path. Reattach
to the original execution and replay its receipts without submitting a second job.

[ADR 0012](0012-pinky-worker-decisions.md) lets a retained worker wait for an answer
where the original implementation would stop the job. [ADR 0013](0013-capture-recorded-reply-images.md)
covers preserving worker images before cleanup and reply composition.

## References

- Implementation PRs: [#995](https://github.com/incipienstation/palmagent/pull/995), [#997](https://github.com/incipienstation/palmagent/pull/997), [#1003](https://github.com/incipienstation/palmagent/pull/1003), [#1069](https://github.com/incipienstation/palmagent/pull/1069)
- Tests: [Provider isolation and durable handoff](../../apps/server/tests/modules/pinky/agent.test.ts), [Admission, worker replay and a single quoted result after update](../../apps/server/tests/integration/http.test.ts), [Chat default and device override](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Conversation ownership](0005-separate-assistant-conversations.md)
- [Account changes](0006-switch-accounts-in-pinky.md)
- [Temporary provider sessions](0007-pinky-codex-history.md)
- [Brain contract](../../apps/server/src/modules/pinky/application/ports/outbound/brain.ts)
