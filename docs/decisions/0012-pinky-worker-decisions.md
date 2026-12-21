# 0012. Keep decisions with the delegated Pinky job

- Date: 2026-12-16
- Status: Proposed
- Implementation: Implemented
- Review question: Keep explicit answers bound to the waiting job and execution event through updates?

## Question and constraints

How can the user guide a delegated job while chatting about unrelated work and
keep a pending decision through an application update?

## Decision

Keep the execution host in charge of the interactive provider session. The Pinky
queue records each decision by job and execution event sequence. The room and
Activity show the same request. A user response targets that request directly.
Brain can ask a question before delegation and consult the queue for progress.
It has no tool to authorize a worker action.

A room may require review before each new delegation. Capture that requirement
when accepting the job. Starting a job leaves provider permissions intact.

## Options and rationale

Restarting with a new prompt could duplicate external changes. Inferring approval
from the next message could bind an unrelated response to the wrong job. Keeping
the provider request open retains its identity and lets interactive work continue
on the original account.

## Consequences

A waiting worker occupies an execution slot. Recovery requires a compatible,
independent host. A missing host yields an unconfirmed outcome. An uncertain
provider write cannot be retried automatically. Revisit this if providers expose
durable, transferable checkpoints.

## Follow-up

This extends [ADR 0011](0011-pinky-brain.md).
[#1028](https://github.com/incipienstation/palmagent/pull/1028) moved answers into chat bubbles.
[#1069](https://github.com/incipienstation/palmagent/pull/1069) added access to pending requests
in earlier conversations.

## References

- Implementation PRs: [#1023](https://github.com/incipienstation/palmagent/pull/1023), [#1028](https://github.com/incipienstation/palmagent/pull/1028)
- Tests: [Worker review, denial and replay after update](../../apps/server/tests/integration/http.test.ts), [Independent replies and preserved drafts](../../apps/web/tests/e2e/new-chat.spec.ts)
- [Worker controls](../../apps/server/src/composition/pinky-decisions.ts)
