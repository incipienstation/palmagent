# 0008. Keep Pinky reminders with their source message or chat

- Date: 2026-12-15
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#976](https://github.com/incipienstation/palmagent/pull/976) on [2026-12-15](https://github.com/incipienstation/palmagent/commit/47e9fdc899f5f3bb0df9e9983080ab91212faf99)
- Implementation review: [Message reminders use a source key separate from the chat timer](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/tasks/adapters/outbound/sqlite-tasks.ts#L361-L380)

## Question and constraints

A user can ask for several follow-ups in one Pinky chat. Each follow-up needs its own
due time and an identifiable subject when the user returns. The selected coding agent
can change between scheduling and delivery.

## Decision

Let the [conversation store](../../apps/server/src/modules/tasks/adapters/outbound/sqlite-tasks.ts)
own a reminder's due time and source message. Rescheduling the same message changes its
due time. Other message reminders and the chat-wide reminder stay independent.

For a conversational request, [Brain](0011-pinky-brain.md) can ask for a missing detail,
then call `schedule_reminder` with the current user message as the source. The
[conversation owner](../../apps/server/src/modules/tasks/application/use-cases/task-service.ts)
checks the active turn, requires a future time and validates the offset against the
supplied or device time zone. It saves the reminder and receipt together before
confirming. During that turn an identical retry returns the receipt, even if the
reminder has fired. A conflicting retry fails.

Explicit commands and reminder controls go directly to the scheduler. Commands carry a
client message ID so replay after delivery cannot schedule the same request again.

When due, post to the original open room and quote the source for a message reminder.
The delivery key includes the due time and, when present, the source key. A restart
between posting and acknowledging the timer can safely retry. A device subscribed at
scheduling time can also receive a push alert.

## Options and rationale

A single due time on the room causes unrelated follow-ups to overwrite each other.
Putting each follow-up into a project task would require choosing a project and would move
the result away from the original exchange. The conversation's durable message keys and
existing reply projection let a reminder reuse the same delivery and reading experience.

## Consequences

A pending reminder survives page reloads, provider changes and server restarts. Delivery
requires the server to be running and can catch up after it restarts. A saved quote allows
Pinky to show the subject before older messages load. Revisit the schedule identity if
users need several independent due times for the same source message.

## Follow-up

[#982](https://github.com/incipienstation/palmagent/pull/982) exposed scheduling to the active agent.
[#1003](https://github.com/incipienstation/palmagent/pull/1003) moved conversational requests to Brain. The server still [checks both stores for due reminders](../../apps/server/src/composition/server-runtime.ts)
after the [one-chat change](0005-separate-assistant-conversations.md). Pausing project
check-ins leaves reminder delivery active.

## References

- Implementation PRs: [#913](https://github.com/incipienstation/palmagent/pull/913), [#976](https://github.com/incipienstation/palmagent/pull/976), [#982](https://github.com/incipienstation/palmagent/pull/982), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Independent reminders, retries and scheduling after clarification](../../apps/server/tests/integration/http.test.ts), [Conversational requests and explicit commands](../../apps/web/tests/e2e/pinky-reminder-command.spec.ts), [Clearing a message reminder while retaining the chat reminder](../../apps/web/tests/e2e/pinky-reminders.spec.ts)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
