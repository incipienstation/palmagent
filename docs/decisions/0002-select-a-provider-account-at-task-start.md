# 0002. Select a provider account at Task start

- Date: 2026-11-29
- Status: Proposed

## Question and constraints

When several accounts are configured for the same provider, when should Palmagent choose the account
that receives a Task's conversation? Operators need to be able to exclude individual accounts from
automatic selection. A work account, for example, may be appropriate only when explicitly selected.
Palmagent already retains the provider profile used to resume a native session. Changing the account
that receives a later turn also changes where conversation context may be sent.

## Options and rationale

We propose choosing the account before the first turn, showing that choice in the new Task form,
and letting the operator override it there. One candidate default is the account configured for the
Space, provided it is eligible for automatic selection. Keep the selected profile for later turns,
including after a restart or a usage-limit interruption. This makes it possible to answer which
account will receive the next message before the operator sends it.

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

Under the proposal, a Task that reaches its account limit can pause and show the reset time when
available. Resuming it uses the same profile. An operator who wants to use another account can
choose it for a new Task. Define the default scope and the behavior when no eligible default is
available before implementing automatic selection.

Reconsider mid-Task switching if provider guidance clarifies the intended subscription use and we
can verify account isolation, the context transferred, and recovery after a partially completed
turn. Record any resulting implementation and verification separately.

## References

- Product discussion and alternatives are summarized in [issue #786](https://github.com/incipienstation/palmagent/issues/786).
- Current session handoff is described in the [user guide](../USER-GUIDE.md). See also the [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/), [Claude Code multi-account authentication](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts), and [Claude Code wrap-up allowance terms](https://support.claude.com/en/articles/17040437-claude-code-wrap-up-allowance).
