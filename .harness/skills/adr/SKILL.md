---
name: adr
description: Find, propose, review, audit or retire Palmagent architecture decisions. Use for consequential trade-offs, conflicts with prior choices and questions about why a design exists.
---

# Architecture decision records

## Find or propose

Start at the [index and template](../../../docs/decisions/README.md). Search related titles and
code, read the constraints and rationale, then follow replacement links to the current decision.
For a "why" question, cite the record and its status. If the rationale is missing, identify
the gap and distinguish any inference from documented reasoning.

Notice explicit requests to record a choice and implicit trade-offs in ownership, persistence,
compatibility, APIs, permissions, deployment and development policy. Reuse a matching decision.
Flag conflicting Accepted rules before implementation. Suggest a proposal when a new constraint
emerges and confirm the scope before recording it. Respect a declined draft. Keep local
implementation choices in the plan or PR.

Check the latest index and filenames for the next number. Draft one choice with actual
alternatives, the deciding constraint, costs, risks and a concrete review question. Use the
original date for a backfill and explain its provenance. Add the index row with the record.

## Review and track

Apply the [transition rules](../../../docs/decisions/README.md#decision-status). Check both
routes to adoption. Preserve existing explicit approvals.

- For explicit approval, verify the maintainer, date and exact scope at the public comment
  or review. Use `Approved by` and `Approval` even if delivery is still planned.
- For implementation, verify the PR merged into `develop`. Match its number, squash SHA and
  UTC date to first-parent history. Review the diff against each constraint, the latest code,
  tests and later decisions. When the choice is implemented and still governs that scope,
  record `Adopted via` and a concrete `Implementation review` finding pinned to the source.
  A retrospective review qualifies. Never invent a reviewer or reset `Reviewed` on a backfill.

Link implementation PRs and tests under References, explain gaps and set the delivery stage
independently. Leave unadopted proposals open. Preserve historical reasoning and adoption
evidence. Verify explicit closure for withdrawal or retirement without replacement. Update
both ends of a replacement and the index together. When catching up on both adoption and
replacement, verify the merge order and describe any remaining recovery obligations.
Record actual checks in the PR. Run the base comparison in [verify](../verify/SKILL.md).

## Weekly audit

Work read-only. Report the pinned commit and any history or access limits. Run
`node scripts/check-decisions.mjs --audit` on a matching checkout. If the routine's local
`develop` is behind the fetched tip, inspect that tip in place. Set `sha` to its full ID.

```sh
git show "${sha}:docs/decisions/README.md"
git grep -E '^- (Status|Date|Approval|Adopted via|Implementation review|Reviewed|Review question|Implementation|Implementation PRs|Tests|Supersedes|Superseded by):' "$sha" -- 'docs/decisions/[0-9]*.md'
git log --first-parent --format='%h %s' "$sha"
```

Match implementation PR numbers to squash commits. Check the cited diffs with `git show`,
read the assertions at `$sha` and scan the last eight days of first-parent history for new
implementations, conflicts and unrecorded decisions. Look beyond titles and ADR numbers.
Check the guide and subsequent decisions. Verify that Accepted choices still apply. Flag
replacements, retired behavior and stale implementation findings. A test file alone cannot
establish a passing run.

Group related questions for maintainers. Prioritize conflicts and reviews due at 30 days.
For each give the ADR, the question, the strongest implementation and test evidence and
the remaining uncertainty. Separate missing evidence or a pending status update from a
design question. A qualifying implementation needs no further approval. Omit resolved
items. If nothing needs a decision, say so. Keep the report in the routine Task.
Never edit records, grant approval or send a report externally.
