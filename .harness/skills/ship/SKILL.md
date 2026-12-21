---
name: ship
description: Merge a verified Palmagent task PR into develop, update local develop, and clean up its worktree.
---

# Ship

Authorized implementation includes squash merge into `develop`, updating local `develop`, and
safe task cleanup. Honor draft, PR-only, merge-hold, and retention requests. `main` merges,
merge-policy changes, and repository visibility changes use [release](../release/SKILL.md).

Use the [PR template](../../../.github/pull_request_template.md) even when supplying a body
from the CLI. Link affected ADRs, conflicts, implementation and test evidence, or state why
no decision record applies. Once a PR number exists, add any missing implementation link to
the record before queueing if possible. Keep a proposal open until you can verify adoption.
The PR being queued cannot supply its own merge evidence. Verify subsequent commits as usual.

Preserve intended author and committer identities. Push the verified commit and open a PR
using the [queue's branch requirements](../../../docs/CI.md#merging-into-develop), including
for managed worktrees. Once the task is ready to merge, local-only verification is complete, and
applicable reviews pass, enqueue the PR and its verified head. Resolve known CI failures
first. The worker follows any running CI for the selected head.
The worker shares its turn with Preview preparation, updates the branch when necessary, and
waits for CI on the resulting head before requesting a protected squash merge. For local
evidence tied to the base commit, pass that SHA as the third argument. Always pin the base
for Stable preparations and compatibility promotions.

```bash
node scripts/queue-develop.mjs <number> <verified-head-sha>
```

Follow the returned Actions run if interrupted. A conflict or changed head requires review
of the affected changes before a new request. Confirm the merged PR head and merge commit.
If the queue updated the task branch, fetch the PR head ref and fast-forward the clean
task worktree to the confirmed merged PR head before running cleanup.

After merge, review the actual squash, tests and effective scope against the linked records.
Use [adr](../adr/SKILL.md) for a scoped follow-up when a reviewed implementation establishes
adoption or replaces an earlier decision. Preserve explicit approval evidence and human
review dates. Report gaps, unresolved decisions or changed assumptions with the PR link.

Ordinary delivery ends with merge and cleanup; CI/CD handles Preview. Load Release or check a host
only when publication intervention or host verification is requested.

## Local cleanup

Complete cleanup in the same delivery turn after confirming the merge. For a manual
`feature/*` worktree under `.harness/worktrees/`, run this from outside the task worktree:

```bash
node scripts/finish-task.mjs --pr <number> --worktree <absolute-task-path>
```

The helper previews Git safety checks. After releasing task sessions and pending tools, add
`--apply`. It refreshes and fast-forwards a clean primary `develop`, removes only a clean
merged task worktree with no ignored files or observable process use,
and deletes the local branch only while its ref exactly matches the merged PR head and the PR merge
commit is in `origin/develop`. This covers squash merges without relying on branch ancestry. The
same command can finish branch cleanup after the worktree is gone. Changed or checked-out branches
are retained; the expected commit is checked atomically during deletion.

A passive shell, agent, or Codex tool host holding only the primary checkout's cwd does not
block its fast-forward. File, executable, and argument references still block it, as do other
processes using that cwd. Any observable process use retains a task worktree slated for deletion.
For another process reported as using the cwd, inspect its command and role. If it is an unrelated
passive tool, rerun with `--passive-primary-pid <pid>` (repeatable). This permits only that cwd
reference during primary updates; file, executable and argument checks still apply. An external
executable alone does not prove passivity. Keep servers, builds, tests and uncertain processes blocked.

For worktrees managed by Claude Code, Codex or Palmagent, use native lifecycle controls
for the worktree and registered branch. [`finish-task.mjs`](../../../scripts/finish-task.mjs)
rejects paths outside `.harness/worktrees/` and branches outside `feature/*` before
updating `develop`. Fetch `origin/develop` separately and confirm it contains the merge
commit. Fast-forward the clean primary `develop` only after the same Git and process
checks as the helper. Retain the worktree and branch while the task session is active
or native cleanup is unavailable.

Investigate each `RETAIN` result. Within the task's authorization, release finished task
processes, remove identified reproducible output when safe, and inspect passive primary-cwd
holders as above. Rerun the helper after resolving recoverable causes. Preserve
user retention requests, uncommitted or unknown data (including ignored files), private data,
active work and uncertain processes. Do not terminate unrelated processes or bypass the
helper's safeguards to finish.

Before the final report, verify the primary branch and working-tree status, compare local `develop`
with the fetched `origin/develop`, and check the task worktree registration, directory and local
branch ref for removal or retention. Verify actual Git and filesystem state even after
repeated helper runs. Report the merge commit, cleanup completed, and each retained resource
with its concrete reason. A successful merge alone does not establish completed cleanup.
