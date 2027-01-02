# Continuous integration

Architecture, invariants, and operational workflows for Palmagent pull-request CI. For
historical measurements, step timings, and bottleneck baselines, see the
[CI performance and evolution audit](CI_AUDIT.md) and the
[test coverage audit](TEST_AUDIT.md).

## Workflow topology

Pull-request CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs a fan-out DAG
gated by the required `validate` job:

- **Entry (`scope` + overlapping `pwa`):** `scope` classifies the complete PR diff via
  [`scripts/ci-scope.mjs`](../scripts/ci-scope.mjs) and validates metadata, skills, links, and
  public-content checks. The [ADR check](../scripts/check-decisions.mjs) compares the checkout
  with the base index even for documentation-only PRs. It verifies implementation-based adoption
  against first-parent squash commits and pinned source files on the `develop` base. PRs into
  `main` use the fetched `origin/develop` history for that evidence. See [blocking errors and advisory
  warnings](decisions/README.md#implementation-and-review). For web or trusted package scopes,
  `pwa` starts alongside `scope` so its build overlaps scope validation and downstream runner setup.
- **Verification lanes:** `tooling` (`typecheck` and `pkg:check`), `server` (`native` and `node`
  lanes), and `web` (four Playwright shards plus an independent `sw` runner) run concurrently after
  `scope`. The Node lane exercises the compatibility adapters. The native lane also runs
  the Go variants of the execution, HTTP, passkey and installation fixtures against the
  built API binary. Keep the test name filters in sync when renaming these cases.
- **Native and packaging lanes:** `native` builds Linux `x64` and `arm64` Rust and Go binaries once per
  run on Ubuntu 22.04 and shares them with `package` (packed npm/CLI/systemd acceptance on Ubuntu
  24.04) and `standalone` (`x64`/`arm64` portable archive checks).
- **Final gate (`validate`):** [`scripts/ci-results.mjs`](../scripts/ci-results.mjs) enforces that
  every selected lane succeeded and rejects unexpected skips, cancellations, or failures.

## Design principles and measurement rules

- **Scope-first selection:** Skipping unrelated lanes is the highest-leverage latency and compute
  optimization (~71% of clean PRs bypass the full gate). New paths, unrecognized dependency graphs,
  and missing diff history fail closed to the full gate.
- **Overlapping shared artifacts:** Never add a serial `needs: pwa` edge before consumer jobs.
  Full-tree PWA cache keys have low first-attempt PR hit rates (~4–5%), so `pwa` must start
  alongside `scope` while consumers complete dependency and Chromium setup in parallel before
  waiting for `ci-pwa`.
- **Decoupled native and packaging lanes:** Keep Rust compilation in shared `native` jobs and keep
  `package` independent of browser shards. Never re-chain packaging behind a Playwright shard.
- **Evaluating CI changes:** Stratify runs by effective scope (`full`, `web-only`, `server-only`,
  `docs/prep`) and actual executed topology, isolate clean first attempts (`run_attempt == 1`) from
  reruns, and report both wall-clock duration (median and P90) and summed runner compute.

PR native jobs cache compiled Cargo dependencies per runner architecture and native
toolchain. Each build compiles the workspace binaries for the checked-out commit and
produces its own artifact manifest. Clean candidate builds on `develop` seed the
base-branch dependency cache for new PRs. Candidate jobs only look up the cache key
and save dependencies after a successful job.

## Shared PWA builds

Pull-request CI builds the PWA once in the `pwa` job and shares it with all four
browser shards, the service-worker check, package validation, and both standalone
checks. Their tests still run on every selected check. Release candidates keep
their existing build and immutable-artifact workflow; they do not consume PR
artifacts or this cache.

The producer uses the same change-selection code as the scope gate and starts
alongside it, avoiding an extra serial dependency. Unselected scopes do not
install dependencies or build/upload a PWA. Consumers prepare concurrently: browsers install their
dependencies and Chromium before looking for the artifact. A bounded wait locates
`ci-pwa` only within the current workflow run and downloads its immutable artifact
ID directly from the archive endpoint. Incomplete listings and transient archive errors
are retried with bounded backoff. The artifact ID stays pinned across download retries.
This avoids making runner setup wait for the build job to finish. The wait
requires read-only Actions access and fails if usable output does not arrive
within the deadline, or if artifact identity or API access is invalid; consumers
never silently rebuild. The final `validate` gate
also requires the selected `pwa` job to succeed.

The artifact carries a receipt outside the served PWA. Every consumer checks its
Git source tree and the complete output file list and SHA-256 hashes. Static web
assets can be consumed on different runner images and architectures; native
binaries and addons keep their separate platform-specific builds and checks.
Consumer-only reruns reuse the retained artifact from the same run and source.
On a full rerun, GitHub may discard uploads from rerun jobs; the producer then
restores its exact cache or builds a fresh upload. If a valid artifact remains
visible, the producer reuses it too instead of replacing files consumers may be
downloading. For missing or expired output, include the producer in the rerun;
consumers wait for the fresh upload. Missing or invalid output never bypasses
the final gate. See [GitHub's job rerun behavior](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

The producer retains the exact-input cache as an optional build optimization.
The `pr-pwa-v2` key includes the complete tracked repository tree, actual Node
version, OS/architecture, runner-image identity, Vite-related environment values,
and dotenv file contents. Source, product version, dependencies, build scripts,
and configuration changes invalidate the key. Different commits with identical
trees can reuse it, subject to GitHub's branch/cache access rules.

Only an exact match with a valid source/checksum receipt skips the producer build.
A missing, partial, corrupt, or unavailable cache is discarded and built normally.
Cache transfer steps have bounded timeouts and do not fail otherwise successful
checks. A fresh build can be cached before consumer tests finish: this caches
build output only, never a successful test result or release approval.

The producer's **PWA build cache** summary records the usable cache result, restore
outcome, build outcome, and actual build seconds. Consumers log artifact wait time.
Compare workflow elapsed time and summed runner time, including setup, artifact
transfer, queueing, and both cache hits and misses. The earlier
[per-runner cache experiment](https://github.com/incipienstation/palmagent/pull/303)
did not measure this overlapping producer/consumer arrangement.

## Web dependency changes

A PR confined to the web app and documentation can use the web checks when its
dependency changes affect only the web workspace. CI compares the web manifest
and the resolved pnpm dependency graphs at the merge base and PR head. It keeps
the PWA build, browser and service-worker tests, typechecks, and tooling checks.
Changes to other workspace inputs, shared resolutions, lockfile settings, or web
package scripts select the full gate. CI also selects the full gate when it
cannot verify the lockfile format or dependency graph.

## Public documentation checks

Extended local verification and pull request CI scan repository Markdown for product-comparison
phrases. To flag a standalone product name, add it on its own line in the
`PALMAGENT_DOC_EXCLUDED_NAMES` Actions repository variable. Use public names only.
The same environment variable configures the extended local check. Matches report the file
and line. Dedicated license and notice files retain their attributions. Review the meaning of new names and links as part of the documentation change.

## Merging into develop

Open ordinary task PRs into `develop` from a `feature/<slug>` branch in the same
repository. The `feature/preview-*` prefix is reserved for Preview preparation.
From a clean, committed task worktree, `node scripts/task.mjs pr --title <title> --body-file <path>`
integrates the current base, scans outgoing commits and opens the PR. For an assigned `agent/*`
checkout, supply `--branch feature/<slug>` to keep its registered branch. Use
`node scripts/task.mjs push <pr-number>` for follow-up commits. See `--help` for pinned bases.

When the PR is ready to merge, submit its number and verified head from the repository checkout:

```bash
node scripts/queue-develop.mjs <pr-number> <verified-head>
```

The command prints the Actions run URL and follows it to completion. The merge job and
Preview preparation share one turn at a time. PR CI can run concurrently, and Preview
releases its turn before building and publishing the candidate. The worker requests a
squash merge only after the current head passes the required check against the latest
`develop`. If verification depends on a particular base, pass its full SHA as a third
argument. A changed source then returns to its owner for verification.

Use the printed run URL to inspect failures. After disconnecting, repeat the command with
`--resume <run-id>` to follow the same run without another dispatch.
A conflicting PR needs a resolution from the task owner and a new request for the
reviewed head. The queue uses the repository-scoped App configured for Preview.
