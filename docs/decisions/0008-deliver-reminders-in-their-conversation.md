# 0008. Deliver reminders in their conversation

- Date: 2026-12-15
- Status: Proposed
- Implementation: Implemented
- Review question: Retain one due time per source message alongside an independent chat reminder?

## Question and constraints

A user can ask for several follow-ups in one Pinky chat. Each follow-up needs its own
due time and an identifiable subject when the user returns. The selected coding agent
can change between scheduling and delivery.

## Decision

Let the conversation store own a reminder's due time and its source message. Scheduling
another reminder for the same message changes its due time. Separate messages can be
scheduled independently. Keep existing conversation-wide reminders as their own subject.

Give Pinky a scheduling tool scoped to the active conversation turn. After a user supplies
the subject and time, the agent calls the tool with the current user message as its source.
The conversation store commits the reminder and a receipt together. Pinky confirms the saved
time after the tool returns. Replaying the same call returns its receipt even after delivery
or cancellation. Use the requesting device’s time zone and push subscription when available.

When a reminder comes due, write an assistant message to the conversation and use its
saved quote to connect it to the original exchange. Use a stable delivery identifier so
a restart between writing the message and acknowledging the timer can safely retry.
Device push is a secondary alert for a device subscribed at scheduling time.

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

[ADR 0011](0011-pinky-brain.md) routes conversational scheduling through Brain. Explicit
scheduling commands and timer delivery stay with the scheduler.
[#1069](https://github.com/incipienstation/palmagent/pull/1069) preserves access to earlier
conversations.

## References

- Implementation PRs: [#976](https://github.com/incipienstation/palmagent/pull/976), [#982](https://github.com/incipienstation/palmagent/pull/982), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Independent reminders, retries and scheduling after clarification](../../apps/server/tests/integration/http.test.ts), [Brain and explicit commands](../../apps/web/tests/e2e/pinky-reminder-command.spec.ts)
- [Pinky conversation history](0005-separate-assistant-conversations.md)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
