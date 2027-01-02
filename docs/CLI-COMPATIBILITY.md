# Scheduled CLI compatibility

Run one Palmagent **script** routine per provider in a Git Space based on
`develop`. Each run starts in a separate clean worktree. Use a 3600 second
timeout and stagger the schedules in the scheduler's timezone. For example,
use `0 */6 * * *` for Codex, `0 1-23/6 * * *` for Antigravity and
`0 2-23/6 * * *` for Claude Code. Each runs every six hours.

Use the repository's `.nvmrc` version of Node on Linux with pnpm, npm, git,
gh, flock, curl and tar. Git and gh must have permission to push feature
branches and submit PRs to the same repository. Fetch and check out
`origin/develop` in the isolated routine worktree before invoking one command.

```sh
node scripts/cli-compat-routine.mjs --provider=codex --apply --allow-codex-repair
node scripts/cli-compat-routine.mjs --provider=antigravity --apply --allow-codex-repair
node scripts/cli-compat-routine.mjs --provider=claude --apply --allow-codex-repair
```

The original Codex command remains valid with the same lock, state, branches
and PR markers. Use `--check-only` in place of both apply flags to inspect
pending releases without delivery or inference. Use `--apply` alone for
automatic delivery with paid repairs disabled. These scripts never update
the installed CLIs or log in to the provider.

## What a passing run establishes

| Provider | Stable source | Credential-free checks |
| --- | --- | --- |
| [Codex](CODEX-COMPATIBILITY.md) | All pending stable npm versions through `latest` | Consumed App Server schemas against the supported binary, exec/resume flags, initialize, adapter and shared-session fixtures |
| [Antigravity](https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli) | [Official installer](https://antigravity.google/cli/install.sh) platform manifest, exact release archive and SHA-512 | `agy acp` flags, ACP v1 initialize, advertised resume and image support, approval and resume fixture |
| [Claude Code](https://code.claude.com/docs/en/setup) | Native `stable` channel, version manifest and platform SHA-256 | Stream-JSON launch flags and control initialize, commands and models arrays, adapter and SDK fixtures |

Native checks support Linux ARM64 and x64. They read release metadata directly,
without executing installer scripts. They use an empty home and an explicit
environment, send only initialize, and start no session prompt. The native
baseline is the repository's adapter tests and declared protocol requirements.
The two native channels publish snapshots. A passing receipt covers the exact
binary sampled, with no claim about skipped builds, actual inference, credentials,
model availability, authenticated resume or other platforms. Claude's existing
minor-wide range stays valid. Its `verifiedThrough` field advances with each
checked stable release, even inside that range. If a release exceeds support,
the range expands through that patch. Both plugin copies are synchronized.

## Failure and delivery

Only the same explicit contract discrepancy observed twice on a candidate
can start repair. Authentication refusals, missing replies, failed processes,
registry, network, checksum, setup and fixture errors stop delivery without
repair. Inspect those errors separately. For example, check an operator login
with `claude auth status` independently of release verification.

With paid repair enabled, the controller checks for an existing ChatGPT Codex
login, records the attempt before launch, and permits one bounded Codex repair
per provider and version in this repository's local state. A failure or
interruption after reservation requires review. Only the affected adapter,
its allowed tests or fixtures and declared contract may change. Recheck the
candidate and run integration checks before promotion. Only Codex repairs also
run one authenticated Codex matrix. The repair and that matrix can consume
account usage. No Claude or Antigravity inference is part of verification.

The controller uses a per-provider repository lock and private state under
`$XDG_STATE_HOME/palmagent` (default `~/.local/state/palmagent`). Preserve this
state across runs. Use one scheduler and checkout per repository. The lock and
attempt ledger do not coordinate independent machines. Native delivery resumes
a pending version first, even after a channel change. Review a held version
before proceeding. A later check picks up the current snapshot after merge.
Retain worktrees and private logs for diagnosis. Only sanitized release evidence
belongs in `docs/<provider>-compatibility-runs.json`.

Each promotion reuses the provider/version feature PR, checks its identity and
requires successful CI on its head before queuing the pinned base and head
for merge into `develop`. An advancing base requires a fresh scan. Paid repairs
require review when the base moves. Draft, closed or modified PRs are held.
Preview publication and installation follow normal release policy. Disable
the affected routine to pause future runs. Stop any active script separately.
