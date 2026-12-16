# 0011. Keep Pinky decisions independent of the inference provider

- Date: 2026-12-15
- Status: Proposed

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

A message can delegate work. Commit the decision, obtain durable worker acceptance,
then publish the model's acknowledgment. Release the room for the next message.
A worker reports its result as a separate event. A scheduled wakeup can request a
later check or remain silent. The host supplies the available tools for each event.

## Options and rationale

A shared provider session makes a long assignment occupy the conversation. A
provider-specific stream also makes the next adapter reproduce the first one's
protocol. One decision per inference costs a new CLI invocation after each tool
call but allows a different implementation to resume from a recorded observation.

## Consequences

Use one runtime owner per journal. The journal stores the admitted event, tool
decisions, results and undelivered outcomes. Tools must deduplicate by call ID.
Workers, messages and timers must deduplicate by room and event ID. A crash between
an external effect and its receipt can repeat delivery. Recovery retries unfinished
turns and leaves failed deliveries pending. Aborting an attempt leaves it recoverable.

The standalone developer preview uses temporary storage and simulated delivery.
Every new Pinky conversation turn uses the decision loop. The server defaults
missing selections to the chat account, including requests from older clients.
Existing rooms retain their history and identity. A provider without a Brain
adapter requires an explicit supported account before sending conversation data.
Provider errors end the turn without retrying on a different account. The server resolves the account from the device choice, binds the chat's
worker settings at admission and owns a durable job queue. After a compatible
application update the new server attaches to the same execution and replays its
events. A missing execution produces an uncertain outcome. Workers originally stopped for
interactive approval or clarification. [Worker decisions](0012-pinky-worker-decisions.md)
describes how a retained execution now receives a user response. Room delivery deduplicates by
the original run ID. Already admitted ADR 0010 turns finish on their original
hosts. New turns keep attachment data and skill selections with the worker input.
Brain sees descriptive metadata and decides when to delegate. Conversational
reminders use Brain. Explicit scheduling commands and timers use the scheduler.

## References

- [Conversation ownership](0005-separate-assistant-conversations.md)
- [Account changes](0006-switch-accounts-in-pinky.md)
- [Current delivery path](0010-pinky-agent-delivery.md)
- [Brain contract](../../apps/server/src/modules/pinky/application/ports/outbound/brain.ts)
- [Recovery and provider tests](../../apps/server/tests/modules/pinky/agent.test.ts)
