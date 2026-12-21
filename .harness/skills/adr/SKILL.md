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

Apply the [transition rules](../../../docs/decisions/README.md#decision-status). Verify the
maintainer, date and explicit scope at the public comment or review before recording approval,
withdrawal or retirement. Preserve past reasoning and evidence. Change both ends of a
replacement and the index together. A newer proposal can be linked as a follow-up.

Compare the implementation with each constraint. Link implementation PRs and tests under
References, explain gaps and set the independent delivery stage. Record the actual check
results in the PR. A merge or backfill never advances the decision or its review date.
Run `node scripts/check-decisions.mjs` and explain remaining warnings.

## Weekly audit

Work read-only. Report the pinned commit and any history or access limits. Run
`node scripts/check-decisions.mjs --audit` on a matching checkout. If the routine's local
`develop` is behind the fetched tip, inspect that tip in place. Set `sha` to its full ID.

```sh
git show "${sha}:docs/decisions/README.md"
git grep -E '^- (Status|Date|Reviewed|Review question|Implementation|Implementation PRs|Tests):' "$sha" -- 'docs/decisions/[0-9]*.md'
git log --first-parent --format='%h %s' "$sha"
```

Match implementation PR numbers to squash commits. Check the cited diffs with `git show`,
read the assertions at `$sha` and scan the last eight days of first-parent history for new
implementations, conflicts and unrecorded decisions. Look beyond titles and ADR numbers.
Check the guide and subsequent decisions. A test file alone cannot establish a passing run.

Group related questions for maintainers. Prioritize conflicts, implemented proposals and
reviews due at 30 days. For each give the ADR, the question, the strongest implementation
and test evidence and the remaining uncertainty. Distinguish missing evidence from a need
for design judgment. Omit resolved items. If nothing needs a decision, say so. Keep the
report in the routine Task. Never edit records, grant approval or send a report externally.
