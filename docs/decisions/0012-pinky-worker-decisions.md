# 0012. Bind worker answers and approvals to the delegated Pinky job

- Date: 2026-12-16
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1023](https://github.com/incipienstation/palmagent/pull/1023) on [2026-12-16](https://github.com/incipienstation/palmagent/commit/e4281c35e141ec0a5cdcede1aaba88b617fd8f0a)
- Implementation review: [Each job routes start reviews and provider responses separately](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/composition/pinky-decisions.ts#L50-L99)

## Question and constraints

How can the user guide a delegated job while chatting about unrelated work and
keep a pending decision through an application update?

## Decision

Keep the execution host in charge of the interactive provider session. Distinguish
three requests that can appear in the same chat.

- A Brain clarification receives a targeted chat reply. That reply grants no permission.
- The [queue](../../apps/server/src/modules/pinky/adapters/outbound/sqlite-jobs.ts) reads
  the room's review policy when saving a job. If required, it creates a start review
  keyed by job ID. Denial ends the job before launch. Approval only queues the work.
- A running worker's question or permission request uses the job ID and execution event
  sequence. Chat and Activity address the same pending request. The server checks the
  room and response type, then sends the answer to the original provider request ID.

Brain can read job status. Its tools cannot authorize worker actions.

## Options and rationale

Restarting with a new prompt could duplicate external changes. Inferring approval
from the next message could bind an unrelated response to the wrong job. Keeping
the provider request open retains its identity and lets interactive work continue
on the original account.

## Consequences

A running worker waiting for the user occupies an execution slot. A pending start review
uses no slot. The queue keeps resolved request IDs until final delivery so replay
cannot reopen them. A second job and the main draft remain available while an answer is
pending. Recovery of a running worker requires a compatible independent host. An uncertain
provider write cannot be retried automatically. Revisit this if providers expose durable,
transferable checkpoints.

## Follow-up

This extends the [Brain queue](0011-pinky-brain.md) to support interactive work.
[#1028](https://github.com/incipienstation/palmagent/pull/1028) added answers in chat bubbles.
[#1045](https://github.com/incipienstation/palmagent/pull/1045) made pending actions independent.
After the move to [one main chat](0005-separate-assistant-conversations.md), Activity
links back to the earlier room that owns a pending request. A
[coding account change](0006-switch-accounts-in-pinky.md) leaves that job on its original profile.

## References

- Implementation PRs: [#1023](https://github.com/incipienstation/palmagent/pull/1023), [#1028](https://github.com/incipienstation/palmagent/pull/1028), [#1045](https://github.com/incipienstation/palmagent/pull/1045), [#1069](https://github.com/incipienstation/palmagent/pull/1069)
- Tests: [Start review, earlier room lookup, denial and duplicate rejection after update](../../apps/server/tests/integration/http.test.ts), [Brain clarification, independent worker answers and preserved drafts](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Worker controls](../../apps/server/src/composition/pinky-decisions.ts)
