# 0010. Let the Pinky agent choose how to deliver a reply

- Date: 2026-12-15
- Status: Proposed

## Question and constraints

A status lookup can take longer than accepting a new assignment. Posting the same acknowledgment
after a fixed delay interrupts both conversations. How can the agent decide whether to promise
a follow-up, and keep that promise through a compatible application update?

## Decision

Palmagent owns the Pinky instructions, tools, conversation history, and follow-up delivery.
The selected provider interprets the request. It can answer directly or invoke
`begin_background_work` with its own message, then continue the assignment in the same run.

On managed installations, the execution host starts the provider and its Pinky tool process from
the release that admitted the run. The tool commits its decision to the execution journal before
returning to the model. The journal and the execution process survive application replacement.
The conversation owner reads the journal in order, saves the acknowledgment with a stable run
receipt, and publishes the outcome when the execution settles. Existing stored promises still
use their original receipts. Development sessions with an in-process provider use the local
conversation owner to record the same decision.

## Options and rationale

Elapsed time measures latency and reveals little about the user's intent. A second model call
to classify every message would also delay simple answers. Giving the active model an explicit
action uses the context it already has and makes its promise recoverable before the work ends.

## Consequences

A device may receive the acknowledgment and final answer together if it reconnects after the run.
A missing provider result or lost local execution can be reported as unconfirmed. Device push
requires a subscription. Physical host loss and incompatible upgrades have different recovery
requirements from a compatible application replacement.

## References

- [Pinky conversation ownership](0005-separate-assistant-conversations.md)
- [Task owner and view lifecycle](../TASK_RUNTIME.md)
