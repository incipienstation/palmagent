---
name: ship
description: Merge a verified Palmagent task PR into develop, update local develop, and clean up its worktree.
---

# Ship

Authorized implementation includes a squash merge to `develop` and safe local cleanup.
Respect draft, PR-only, merge-hold and retention requests. For `main`, merge policy or
repository visibility, use [release](../release/SKILL.md).

Preserve intended commit identities. Review the committed work and author the
[PR body](../../../.github/pull_request_template.md). Explain decisions, conflicts, coverage
and limits. From the task checkout use `node scripts/task.mjs pr --title <title> --body-file <path>`.
Use `push <number>` for follow-up commits. See `--help` for drafts, managed branches and pinned
bases. Use `--adr` for affected decisions without record edits. Resolve conflicts and repeat
affected [verification](../verify/SKILL.md) before retrying.

Add missing implementation links once the PR exists when possible. Keep proposals open
until adoption is established. Once ready, with applicable reviews complete and known CI
failures resolved, queue the returned number and verified head. Pin the base for Stable
preparation, compatibility promotion and other source-specific evidence.

`node scripts/queue-develop.mjs <number> <verified-head> [pinned-base]`

Resume an interrupted run with `--resume <run-id>`. Review conflicts or changed heads
before a fresh request. Review the actual squash, tests and effective scope for
[ADR follow-up](../adr/SKILL.md). Report gaps or changed assumptions with the PR link.
CI/CD owns automatic Preview. Check publication or a host only on request.

## Local cleanup

Finish in the same turn after merge. Release finished task sessions. From outside a manual
task worktree use `node scripts/finish-task.mjs --pr <number> --worktree <absolute-path> --apply`.
Omit `--apply` for a preview. For managed worktrees use `--primary-only` in place of
`--worktree` and leave worktree and branch disposal to native controls.

Investigate `RETAIN`. Remove only confirmed reproducible task output. Use `--remove-node-modules`
only for disposable dependencies installed by this task. Preserve unknown, private, uncommitted
or active data. Use `--passive-primary-pid` only for an inspected,
unrelated passive cwd holder. Never exempt a server, build, test or uncertain process.
Retry recoverable blockers through the helper. Report the merge commit, verified cleanup
and concrete reasons for any retention.
