---
name: verify
description: Run Palmagent checks appropriate to the change scope before delivery, or report a verification-only result.
---

# Verify

Review the diff against relevant [decisions](../adr/SKILL.md), their constraints, later
changes and actual test assertions. Flag unresolved conflicts, new choices and uncovered scope.
Use the [test selection policy](../plan/references/testing.md) for test changes. Review assets
and private context that pattern matching can miss.

Require local evidence for behavior CI cannot reproduce, such as device, host integration
or existing installation state. For editors beside controls, check wrapped and scrolling drafts
at narrow mobile and desktop widths. Verify the text, caret and scrollbar clear the buttons.
Record actual checks and limits in the PR. Repeat affected checks after conflict resolution.

- For delivery, continue to [ship](../ship/SKILL.md). Its PR commands own the outgoing scan.
- For verification only, run `node scripts/verify-local.mjs`. Include `--adr` for affected
  decisions. Report the result and explain remaining warnings.
- For offline regression checks or CI diagnosis, use `node scripts/verify-local.mjs --extended`.
  See `--help` for planning, offline bases, timeouts and resuming. Start fresh after external
  tools or services change.

Use the [candidate policy](../release/references/automation.md#candidate-automation) for releases
and [compatibility checks](../release/references/channels-and-updates.md#changing-the-cli-plugin-contract)
for breaking CLI changes.

## Waiting for checks

Keep one execution per check. Resume a yielded wrapper or interrupted watcher. Investigate
failures or stalls. Missing evidence never establishes a pass.
