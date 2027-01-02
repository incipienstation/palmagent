# Architecture decision records

Write a record when a future maintainer would need to know why a choice was made before changing it.
Examples include who owns persisted data, when a session may change accounts, and which versions
must remain compatible. A routine fix can keep its rationale in the PR.

## Index

| Record | Status | Date |
| --- | --- | --- |
| [0001. Record consequential design choices in the repository](0001-record-consequential-design-choices.md) | Accepted | 2026-11-28 |
| [0002. Select a provider account at Task start](0002-select-a-provider-account-at-task-start.md) | Accepted | 2026-11-29 |
| [0003. Start with manual provider account selection](0003-start-with-manual-provider-account-selection.md) | Accepted | 2026-11-30 |
| [0004. Count client-device categories independently](0004-client-device-categories.md) | Accepted | 2026-11-30 |
| [0005. Keep Pinky history separate from project Tasks](0005-separate-assistant-conversations.md) | Accepted | 2026-12-06 |
| [0006. Switch Pinky coding accounts between turns](0006-switch-accounts-in-pinky.md) | Accepted | 2026-12-06 |
| [0007. Keep Pinky conversation continuity outside Codex history](0007-pinky-codex-history.md) | Accepted | 2026-12-12 |
| [0008. Keep Pinky reminders with their source message or chat](0008-deliver-reminders-in-their-conversation.md) | Accepted | 2026-12-15 |
| [0009. Remember Pinky’s reply language across conversations](0009-remember-pinky-reply-language.md) | Accepted | 2026-12-15 |
| [0010. Pinky’s original same-run delivery and recovery](0010-pinky-agent-delivery.md) | Superseded | 2026-12-15 |
| [0011. Use a provider-independent Brain for new Pinky turns](0011-pinky-brain.md) | Accepted | 2026-12-15 |
| [0012. Bind worker answers and approvals to the delegated Pinky job](0012-pinky-worker-decisions.md) | Accepted | 2026-12-16 |
| [0013. Capture reply images from recorded output links](0013-capture-recorded-reply-images.md) | Accepted | 2026-12-21 |
| [0014. Keep a bounded memory across Pinky conversations](0014-pinky-memory.md) | Superseded | 2026-12-21 |
| [0015. Keep general file bodies outside the execution journal](0015-execution-file-inputs.md) | Accepted | 2026-12-22 |
| [0016. Run background reviews whenever Pinky is enabled](0016-pinky-proactive.md) | Superseded | 2026-12-24 |
| [0017. Tie long-term memory to the Pinky switch](0017-pinky-memory-switch.md) | Accepted | 2026-12-24 |
| [0018. Stream committed project Task events over a private socket](0018-task-event-stream.md) | Superseded | 2026-12-24 |
| [0019. Serve project Task history cursors through an optional Go API](0019-go-history-stream.md) | Superseded | 2026-12-24 |
| [0020. Publish project Task history from the Go writer](0020-go-task-owner.md) | Superseded | 2026-12-24 |
| [0021. Serve live Task history from the Go gateway](0021-go-task-gateway.md) | Superseded | 2026-12-24 |
| [0022. Wake the Go diagnostic reader on file changes](0022-go-diagnostic-reader.md) | Accepted | 2026-12-24 |
| [0023. Schedule routines in a retained Go process](0023-go-routine-scheduler.md) | Superseded | 2026-12-24 |
| [0024. Open recorded sandbox HTML links in the isolated viewer](0024-sandbox-html-links.md) | Proposed | 2026-12-30 |
| [0025. Put installed product policy in Go](0025-backend-ownership.md) | Accepted | 2026-12-30 |
| [0026. Match runtime transports to ownership and recovery](0026-runtime-boundaries.md) | Accepted | 2026-12-30 |
| [0027. Authorize committed reads in the Go gateway](0027-go-snapshot-reads.md) | Accepted | 2026-12-30 |
| [0028. Commit routine policy in the retained Go scheduler](0028-go-routine-policy.md) | Accepted | 2026-12-30 |
| [0029. Retain linked file exports with the reply](0029-reply-files.md) | Accepted | 2026-12-30 |
| [0030. Project committed execution output in the Go Task owner](0030-project-retained-executions.md) | Accepted | 2026-12-31 |
| [0031. Share Task metadata and schedule notifications in Go](0031-share-task-metadata.md) | Accepted | 2027-01-01 |
| [0032. Run retained terminal hosts in Rust](0032-retain-native-terminals.md) | Accepted | 2027-01-01 |
| [0033. Keep web behavior with the page that owns it](0033-web-page-ownership.md) | Accepted | 2027-01-01 |
| [0034. Assign authenticated application services to Go](0034-go-application-services.md) | Accepted | 2027-01-02 |
| [0035. Run the execution host in Go with a private provider adapter](0035-execution-host.md) | Accepted | 2027-01-02 |
| [0036. Use Go for packaged CLI routing and installation policy](0036-installation-policy.md) | Accepted | 2027-01-02 |

## Recording a choice

Start with the question. Read related decisions, follow their replacement links and check for
conflicts with an Accepted constraint. Reuse an existing record when it still fits. Propose one
new record for each distinct choice. `node scripts/decision.mjs propose <slug> --title <title>`
creates the numbered template and index entry. For retrospective entries, specify the original
`--date YYYY-MM-DD` and explain the provenance. Refresh the table after edits with
`node scripts/decision.mjs index`. Keep current behavior in the owning guide.

### Decision status

| From | To | What to record |
| --- | --- | --- |
| New | Proposed | The direction, actual alternatives, trade-offs and question a maintainer should answer. |
| Proposed | Accepted | Explicit maintainer approval or a reviewed, merged implementation that still governs the recorded scope. |
| Proposed | Superseded | Backfill both adoption and replacement with two reviewed implementations in merge order. |
| Proposed | Withdrawn | Who closed the proposal before acceptance, the evidence and the reason. |
| Accepted | Deprecated | Who retired the choice without a replacement, the evidence and the impact. |
| Accepted | Superseded | The accepted replacement and what changed. Preserve the original adoption evidence and reasoning. |

Keep a choice Proposed while adoption is unresolved. A planning PR, a partial rollout, a
passing test or a closed issue alone cannot establish adoption. Preserve historical dates
and evidence. To revisit a closed decision, propose a new one.

Use one of these routes for acceptance. Put each field on one line in the opening list.
Remove the resolved `Review question` and update the index in the same change.

- **Explicit approval.** `Approved by` holds the maintainer's GitHub handle. `Approval` links
  the UTC decision date to their explicit issue comment or PR review. Check their authority
  and the exact scope they confirmed. This can precede delivery. Preserve existing confirmations
  such as [ADR 0002](0002-select-a-provider-account-at-task-start.md).
- **Adoption through implementation.** Review the merged PR diff, current code, relevant tests
  and later changes. Confirm that the choice is implemented and still applies. Identify the PR
  that put that scope into effect. Include it in `Implementation PRs` and set `Implementation`
  to `Implemented`. In `Adopted via`, link its `#number`, then write `on` and link the UTC
  merge date to the full squash commit. In `Implementation review`, link a concrete finding to
  the reviewed file at a full commit SHA. See [ADR 0011](0011-pinky-brain.md). A retrospective
  review of the merged implementation qualifies. It makes no claim about a maintainer vote.

Keep the remaining fields separate from the adoption evidence.

- `Reviewed` optionally links the date of the last substantive human review using the explicit
  confirmation format. A new commit, evidence backfill or automated audit leaves that date alone.
- `Closed by` and `Closure` use the explicit handle and dated evidence format for Withdrawn
  and Deprecated. Explain why in Follow-up. Keep the original adoption evidence when deprecating.
- `Superseded by` links to one higher-numbered record. Put the reciprocal `Supersedes` link on
  the accepted successor in the same change. Use the four-digit number as link text and the
  sibling filename as target. Separate multiple predecessors with commas. A successor can later
  be superseded or deprecated in its own right. Use ordinary links in Follow-up for proposals,
  partial changes and related choices. Only an accepted replacement retires an accepted decision.

When a record missed both adoption and replacement, document both in one update. A Proposed
record may move directly to Superseded only with reviewed implementation evidence for the
original choice and a later, Accepted successor. Pin the original finding to the historical
code. Explain any surviving compatibility obligations, as in [ADR 0010](0010-pinky-agent-delivery.md).

### Implementation and review

Track delivery separately as `Planned`, `Partial`, `Implemented` or `Deferred`. Describe any
uncovered scope, later changes or conditions for resuming work in Follow-up. Implemented
records what landed, even if a later change narrowed its use. Verify the current contract
against the relevant code, tests and guide before relying on it.

Under References, list implementation PRs as linked `#number` labels and tests as relative
links with the behavior in the label. Keep each list on one line. See
[ADR 0003](0003-start-with-manual-provider-account-selection.md). Record actual results and
limits in the PR. After merge, verify the squash commit and review the effective scope.
Record any newly established adoption in a follow-up. Keep a proposal open and explain the
gap if delivery or the review remains incomplete.

Run `node scripts/check-decisions.mjs` from the repository root. Add `--base <full-commit-sha>`
to check transitions, removals and implementation evidence against Git history. PR CI runs
this check even for documentation changes. It blocks duplicate IDs, index drift, invalid status
or dates, missing adoption or closure evidence and inconsistent replacement links. For adoption
through implementation it matches each PR number, SHA and UTC date to a squash on `develop`
and checks that the cited file exists at a snapshot at or after that merge. Reviewers check
the meaning of confirmations and whether the code still enforces the recorded choice.

Warnings flag implementation on a proposal, 30 or more UTC days since its last review
(or proposal date), and missing PR or test evidence on open, accepted or implemented work.
An early proposal may legitimately lack both. Explain the gap in the PR. Existing repository
checks still reject broken local Markdown links.

### Weekly audit

Run `node scripts/check-decisions.mjs --weekly` for a pinned local `develop` snapshot.
Use `--recent <snapshot-sha>` for the last eight days of first-parent changes or `--audit`
to inspect working files against HEAD. The audit reports unverifiable
adoption evidence as a gap. A missing local commit may indicate incomplete history.
The report leaves records and review dates unchanged.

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
