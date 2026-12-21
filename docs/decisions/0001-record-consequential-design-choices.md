# 0001. Record consequential design choices in the repository

- Date: 2026-11-28
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1100](https://github.com/incipienstation/palmagent/pull/1100) on [2026-12-21](https://github.com/incipienstation/palmagent/commit/b9786e1c0b3717b9c0684b96712adb5be8c99d99)
- Implementation review: [CI checks the decision index against the PR base](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/.github/workflows/ci.yml#L40-L44)

## Question and constraints

How can a contributor starting from a checkout find the reasoning behind a choice that may later
need revisiting? Planning can precede an implementation PR, and a subject guide may already explain
the trade-off.

## Decision

Index short, numbered records for choices whose trade-offs a future maintainer will need.
Keep the choice, alternatives and rationale in the record. Track delivery with implementation
PRs and tests. Record adoption when a maintainer explicitly agrees or a review of a merged
implementation shows that the choice governs current behavior. The
[lifecycle rules](README.md#decision-status) describe the evidence for each route.

A proposed record gives an open question a stable home during planning, as the
[CLI and plugin compatibility discussion](https://github.com/incipienstation/palmagent/issues/481)
illustrates. When a guide already explains the reasoning, the record can point to it.

## Options and rationale

Keeping decisions in issues and PRs costs little to maintain. For example, the reasoning behind
retaining a delivered image is available to anyone who finds the [original issue](https://github.com/incipienstation/palmagent/issues/755)
and [implementation PR](https://github.com/incipienstation/palmagent/pull/759).
Requiring a record for every change would make decisions easy to locate, but would duplicate the
PR summary for routine fixes and make consequential choices harder to find.

## Consequences

Authors and reviewers must decide which choices merit a record and keep its status in sync with
the index. Revisit that cost after the convention has been used on real decisions. In particular,
check whether contributors can find the rationale from a checkout and whether records duplicate
material that would be easier to maintain in a guide.

## Follow-up

The [proposal](https://github.com/incipienstation/palmagent/issues/786) closed when the pilot
landed. [#787](https://github.com/incipienstation/palmagent/pull/787) explicitly left adoption
open. [#823](https://github.com/incipienstation/palmagent/pull/823) added the [authoring skill](../../.harness/skills/adr/SKILL.md).
[ADR 0002](0002-select-a-provider-account-at-task-start.md) and
[ADR 0003](0003-start-with-manual-provider-account-selection.md) exercised explicit acceptance.

[#1100](https://github.com/incipienstation/palmagent/pull/1100) connected planning, verification and shipping to the
[PR template](../../.github/pull_request_template.md), [CI](../../.github/workflows/ci.yml)
and [weekly audit](README.md#weekly-audit). [#1106](https://github.com/incipienstation/palmagent/pull/1106)
checked ten proposals against the implementation under the earlier explicit-approval rule.
[#1110](https://github.com/incipienstation/palmagent/pull/1110) adds a second way to record
adoption. The review links the decision to the implementation that put it into effect
and a source snapshot showing the behavior.

## References

- Implementation PRs: [#787](https://github.com/incipienstation/palmagent/pull/787), [#823](https://github.com/incipienstation/palmagent/pull/823), [#1100](https://github.com/incipienstation/palmagent/pull/1100), [#1110](https://github.com/incipienstation/palmagent/pull/1110)
- Tests: [Index, transitions, both adoption routes, merge history and review age](../../scripts/tests/decisions.test.mjs), [Documentation and PR template scope](../../scripts/tests/ci-scope.test.mjs)
- [Record validation](../../scripts/lib/decisions.mjs) and [audit output](../../scripts/check-decisions.mjs)
