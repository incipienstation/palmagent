# 0002. Select a provider account at Task start

- Date: 2026-11-29
- Status: Accepted
- Implementation: Implemented
- Approved by: @incipienstation
- Approval: [2026-11-29](https://github.com/incipienstation/palmagent/pull/800#pullrequestreview-6101177013)

## Question and constraints

When several accounts are configured for the same provider, when should Palmagent choose the account
that receives a Task's conversation? Operators need to be able to exclude individual accounts from
automatic selection. A work account, for example, may be appropriate only when explicitly selected.
Palmagent already retains the provider profile used to resume a native session. Changing the account
that receives a later turn also changes where conversation context may be sent.

## Decision

Choose the provider account before the first turn and keep it for the lifetime of the Task.
Every later turn uses that account, including after a restart, resume, or usage-limit interruption.
This keeps the destination of the conversation predictable.

[ADR 0003](0003-start-with-manual-provider-account-selection.md) records the first version's
manual selection rules, including how an operator can set a Space default.

## Options and rationale

Manual selection for every new Task also makes the destination clear, at the cost of a repeated
choice for operators who consistently use the same account in a Space. Ranking eligible accounts
by remaining allowance at Task start is another option. It could reduce interruptions, but choosing
a fresh subscription whenever an allowance runs low raises a provider-policy question even at
Task start. If quota ranking is pursued, the stated preference gives the weekly reset more weight
than the five-hour reset. The eligibility threshold and ranking rule remain open.

Switching during a Task, automatically or on confirmation, could let work continue sooner. It
would also require deciding which history to send to the next account and how to recover a turn
that already performed tool actions. A confirmation can identify the destination, but does not
resolve whether using another subscription after a limit is permitted. OpenAI prohibits
circumventing rate limits or restrictions. Anthropic documents separate work and personal profiles
and names multi-account attempts to get around usage limits as a reason to withhold the Claude Code
wrap-up allowance. Public suspension reports do not establish what caused any particular suspension.

## Consequences

When a Task reaches its account limit, it can pause and show the reset time when
available. Resuming it uses the same profile. An operator who wants to use another account can
choose it for a new Task. Define the default scope and the behavior when no eligible default is
available before implementing automatic selection.

Reconsider mid-Task switching if provider guidance clarifies the intended subscription use and we
can verify account isolation, the context transferred, and recovery after a partially completed
turn. Record any resulting implementation and verification separately.

## Follow-up

[ADR 0006](0006-switch-accounts-in-pinky.md) scopes account changes to Pinky. It leaves ordinary
Task pinning intact.

## References

- Implementation PRs: [#843](https://github.com/incipienstation/palmagent/pull/843)
- Tests: [Creation retries and follow-ups after disabling the chosen profile](../../apps/server/tests/integration/http.test.ts)
- Product discussion and alternatives are summarized in [issue #786](https://github.com/incipienstation/palmagent/issues/786).
- Current session handoff is described in the [user guide](../USER-GUIDE.md). See also the [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/), [Claude Code multi-account authentication](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts), and [Claude Code wrap-up allowance terms](https://support.claude.com/en/articles/17040437-claude-code-wrap-up-allowance).
