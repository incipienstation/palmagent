---
name: adr
description: Find, propose, review, audit or retire Palmagent architecture decisions. Use for consequential trade-offs, conflicts with prior choices and questions about why a design exists.
---

# Architecture decision records

## Find or propose

Start at the [index](../../../docs/decisions/README.md). Follow replacement links and
compare the relevant constraints with the code. For a “why” question, cite status and
rationale. Identify missing evidence and label inferences.

Recognize explicit requests and consequential trade-offs in ownership, persistence,
compatibility, APIs, permissions, deployment or policy. Reuse a fitting record. Flag
conflicts with Accepted rules before implementation. Confirm the scope of a new proposal,
respect a declined draft and keep routine choices in the plan or PR.

Use `node scripts/decision.mjs propose <slug> --title <title>` for a confirmed draft.
Explain one choice, alternatives, deciding constraint, costs, risks and a concrete review
question. For backfills use `--date` with the original date and explain its provenance.

## Review and track

Apply the [transition rules](../../../docs/decisions/README.md#decision-status).
Keep adoption and delivery stage independent. Preserve historical reasoning, explicit
approvals and actual review dates.

- Verify the maintainer, date and scope at the public review or comment before recording
  explicit approval, even when delivery is planned.
- For implementation adoption, review the merged diff against each constraint, current
  source, tests and later decisions. Record a pinned finding only where the choice still
  governs. Retrospective review qualifies. An open PR cannot establish its own adoption.

Link implementation PRs and tests, describe gaps and leave unadopted proposals open.
Require explicit closure for withdrawal or retirement without replacement. Only an Accepted
replacement can supersede an Accepted record. Update both ends, explain remaining recovery
obligations and run `node scripts/decision.mjs index` after metadata changes.
[Verify](../verify/SKILL.md) the result.

## Weekly audit

Use `node scripts/check-decisions.mjs --weekly` and `--recent <snapshot-sha>` for the
eight-day review. Inspect relevant diffs and assertions at that snapshot. Look beyond titles
for missing decisions, conflicts, replacements, partial implementations and stale findings.
A test file alone cannot establish a passing run.

Report the snapshot and freshness limits. Group questions by decision, prioritizing conflicts
and reviews due at 30 days. Give the strongest evidence and remaining uncertainty. Separate
evidence gaps and pending status updates from choices requiring maintainers. Omit resolved
items and say when none remain. Keep the audit read-only and the report in the routine Task.
