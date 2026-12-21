# Architecture decision records

Write a record when a future maintainer would need to know why a choice was made before changing it.
Examples include who owns persisted data, when a session may change accounts, and which versions
must remain compatible. A routine fix can keep its rationale in the PR.

## Index

| Record | Status | Date |
| --- | --- | --- |
| [0001. Record consequential design choices in the repository](0001-record-consequential-design-choices.md) | Proposed | 2026-11-28 |
| [0002. Select a provider account at Task start](0002-select-a-provider-account-at-task-start.md) | Accepted | 2026-11-29 |
| [0003. Start with manual provider account selection](0003-start-with-manual-provider-account-selection.md) | Accepted | 2026-11-30 |
| [0004. Count client-device categories independently](0004-client-device-categories.md) | Proposed | 2026-11-30 |
| [0005. Keep Pinky history separate from project Tasks](0005-separate-assistant-conversations.md) | Proposed | 2026-12-06 |
| [0006. Switch Pinky coding accounts between turns](0006-switch-accounts-in-pinky.md) | Proposed | 2026-12-06 |
| [0007. Keep Pinky conversation continuity outside Codex history](0007-pinky-codex-history.md) | Proposed | 2026-12-12 |
| [0008. Keep Pinky reminders with their source message or chat](0008-deliver-reminders-in-their-conversation.md) | Proposed | 2026-12-15 |
| [0009. Remember Pinky’s reply language across conversations](0009-remember-pinky-reply-language.md) | Proposed | 2026-12-15 |
| [0010. Pinky’s original same-run delivery and recovery](0010-pinky-agent-delivery.md) | Proposed | 2026-12-15 |
| [0011. Use a provider-independent Brain for new Pinky turns](0011-pinky-brain.md) | Proposed | 2026-12-15 |
| [0012. Bind worker answers and approvals to the delegated Pinky job](0012-pinky-worker-decisions.md) | Proposed | 2026-12-16 |
| [0013. Capture reply images from recorded output links](0013-capture-recorded-reply-images.md) | Proposed | 2026-12-21 |
| [0014. Keep a bounded memory across Pinky conversations](0014-pinky-memory.md) | Proposed | 2026-12-21 |

## Recording a choice

Start with the question. Read related decisions, follow their replacement links and check for
conflicts with an Accepted constraint. Reuse an existing record when it still fits. Propose one
new record for each distinct choice. Use the next unused four-digit number and a short filename
such as `NNNN-short-title.md`. Retain the original date and identify retrospective entries.
Update the index in the same PR, in number order. Keep current behavior in the owning guide.

### Decision status

| From | To | What to record |
| --- | --- | --- |
| New | Proposed | The direction, actual alternatives, trade-offs and question a maintainer should answer. |
| Proposed | Accepted | A maintainer's explicit agreement to this choice, with their handle and dated confirmation. |
| Proposed | Withdrawn | Who closed the proposal before acceptance, the evidence and the reason. |
| Accepted | Deprecated | Who retired the choice without a replacement, the evidence and the impact. |
| Accepted | Superseded | The accepted replacement and what changed. Preserve the original approval and reasoning. |

A planning PR may merge while the decision is Proposed. A merge, test pass or closed issue
establishes no design approval. Keep historical entries, including their dates and approval
evidence. To revisit a closed decision, propose a new one.

Add the relevant fields to the opening list. Each field occupies one line.

- `Approved by` holds the maintainer's GitHub handle. `Approval` links the UTC decision date to
  their explicit issue comment or PR review. See [ADR 0002](0002-select-a-provider-account-at-task-start.md).
  Check the author's authority and the exact scope they confirmed. A review of the implementation
  alone is insufficient.
- `Reviewed` optionally links the date of the last substantive human review using the same format.
  A new commit, evidence backfill or automated audit leaves that date alone.
- `Closed by` and `Closure` use the same handle and dated evidence format for Withdrawn
  and Deprecated. Explain why in Follow-up. Keep the original approval when deprecating.
- `Superseded by` links to one higher-numbered record. Put the reciprocal `Supersedes` link on
  the accepted successor in the same change. Use the four-digit number as link text and the
  sibling filename as target. Separate multiple predecessors with commas. A successor can later
  be superseded or deprecated in its own right. Use ordinary links in Follow-up for proposals,
  partial changes and related choices. Only an accepted replacement retires an accepted decision.

### Implementation and review

Track delivery separately as `Planned`, `Partial`, `Implemented` or `Deferred`. Describe any
uncovered scope, later changes or conditions for resuming work in Follow-up. Implemented
records what landed, even if a later change narrowed its use. Verify the current contract
against the relevant code, tests and guide before relying on it.

Under References, list implementation PRs as linked `#number` labels and tests as relative
links with the behavior in the label. Keep each list on one line. See
[ADR 0003](0003-start-with-manual-provider-account-selection.md). Record actual results and
limits in the PR. After merge, verify the merge commit and reconcile missing links in a
follow-up. A proposal with implementation evidence still needs an explicit decision.

Run `node scripts/check-decisions.mjs` from the repository root. Add `--base <full-commit-sha>`
to check transitions and removals against the base index. PR CI runs this check even for
documentation changes. It blocks duplicate IDs, index drift, invalid status or dates, missing
approval or closure evidence and inconsistent replacement links. It checks the form of public
confirmations offline. Reviewers verify their meaning.

Warnings flag implementation on a proposal, 30 or more UTC days since its last review
(or proposal date), and missing PR or test evidence on open, accepted or implemented work.
An early proposal may legitimately lack both. Explain the gap in the PR. Existing repository
checks still reject broken local Markdown links.

### Weekly audit

Run `node scripts/check-decisions.mjs --audit` in a checkout with `develop` history for the
open questions, implementation commits and linked tests. A missing local commit may indicate
incomplete history. The report leaves records and review dates unchanged.

The [weekly routine](../../.harness/skills/adr/references/weekly-audit.json) runs a read-only
Codex review in the Palmagent Space for this repository. Its weekly preset uses Monday at
09:00 in the scheduler's timezone. The report appears in the resulting Task. The routine uses
the installation's Codex account. Check `palmagent routine spaces` for the timezone and a
Space based on `develop`, then `palmagent routine list` to avoid duplicates.
The routine compares its checkout with the locally fetched `origin/develop`. It can inspect a
newer fetched commit without changing branches. Its report identifies the snapshot and any
limits on freshness.

To configure the routine once with a compatible CLI, supply the selected Space ID in `SPACE_ID`.

```sh
jq --arg id "$SPACE_ID" '. + {repoId: $id}' .harness/skills/adr/references/weekly-audit.json |
  palmagent routine create --file -
```

Verify the schedule and next run with `palmagent routine get <id>`. An audit should surface
questions that need human judgment and separate them from mechanical evidence gaps.

## Template

```markdown
# NNNN. Decision title

- Date: YYYY-MM-DD
- Status: Proposed
- Implementation: Planned
- Review question: What should the maintainer decide?

## Question and constraints

What prompted the choice? Which guarantees and earlier decisions apply?

## Decision

State one concrete direction and its scope.

## Options and rationale

Which alternatives did we consider? What constraint tipped the balance?

## Consequences

What improves, what gets harder, and which risk or new evidence would reopen the choice?

## Follow-up

Link related decisions and explain later changes or deferrals.

## References

- Implementation PRs:
- Tests:
- Discussion and other evidence:
```
