# 0003. Start with manual provider account selection

- Date: 2026-11-30
- Status: Accepted
- Implementation: Implemented
- Approved by: @incipienstation
- Approval: [2026-11-30](https://github.com/incipienstation/palmagent/pull/800#pullrequestreview-6117887289)

## Question and constraints

How should an operator with several accounts choose one for a new Task? The immediate need is to
connect, recognize and select accounts. Each Space starts with its provider defaults unset. Only
an explicit settings change assigns a Space default. Task creation must also work for existing
installations that use a single provider profile.

## Decision

List accounts in Settings, grouped by provider. Each entry has a stable identity,
an editable display name and a reference to a provider login profile. Two accounts can share a
provider and have different profiles. Renaming an entry preserves its identity. The provider's
login flow handles credentials.

On a new Task, show the account that will receive the first message. With one configured account,
show that account and preserve the existing single-account flow. With several accounts, preselect
the Space default only if the operator set it for that provider. Otherwise ask the operator to
choose. If a configured default is unavailable, show which account needs attention and let the
operator reconnect it or choose another. A per-Task choice leaves the Space setting as configured.

## Options and rationale

A priority list or quota ranking would also pick an account, but would require fallback rules
and an explanation of why a particular account was chosen. Manual selection lets operators manage
work and personal accounts before those rules are settled. Keep one point in Task creation that
resolves the selected account to its provider profile. Execution and resume already use the saved
Task profile. An existing Task can continue to use that profile as installations adopt named accounts.

## Consequences

Operators with several accounts and no Space default make one explicit choice per new Task. A
Space default saves that step for repeated work. A disabled account can be hidden from new choices
while existing Tasks keep their original binding.

Revisit automatic selection when repeated manual choices demonstrate a need beyond Space defaults
and provider guidance supports the intended use. A future selector could supply an eligible
account ID at the same creation step. Candidate lists, quota weights and fallback policies can
then be designed against that use case.

## Follow-up

[#873](https://github.com/incipienstation/palmagent/pull/873) later moved account controls. The
initial choice still follows
[the Space default and explicit selection rules](../../packages/shared/src/task-accounts.ts). Automatic ranking remains open.

## References

- Implementation PRs: [#843](https://github.com/incipienstation/palmagent/pull/843)
- Tests: [First message with an explicit account](../../apps/web/tests/e2e/dispatch.spec.ts), [Unavailable defaults and mismatched accounts](../../apps/server/tests/integration/http.test.ts)
- [Account management and routing discussion](https://github.com/incipienstation/palmagent/issues/786)
- [Accepted decision on account pinning](0002-select-a-provider-account-at-task-start.md)
