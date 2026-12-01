# CI performance and evolution audit — November 2026

This audit evaluates the pull-request and release CI pipelines across 3.5 months of history
(2026-08-15 through 2026-11-30 at `develop` commit `3365f9aa`) to establish how each workflow
change affected latency, runner compute cost, reliability, and bottlenecks.

## Scope and methodology

The dataset covers all hosted GitHub Actions runs recorded through 2026-11-30:

- **[Pull-request CI](../.github/workflows/ci.yml):** 1,424 total runs (1,404 `pull_request`,
  19 `push`, 1 `workflow_dispatch`), comprising 1,112 passes, 112 failures, and 200 cancellations.
  Complete job and step timestamps were collected for all 1,224 completed runs, yielding **1,034
  clean first-attempt passes** (`run_attempt == 1`) and 78 passes requiring a rerun.
- **[Release publication](../.github/workflows/npm-publish.yml):** 477 runs (339 passes, 136
  failures, 2 cancellations).
- **[Automatic Preview](../.github/workflows/preview-release.yml):** 887 runs (591 passes, 157
  failures, 135 cancellations, 4 skipped).

Each CI run is classified by the **actual job/step topology executed** and by its **effective
change scope** (`full`, `web-only`, `server-only`, `docs/prep`, or mixed `partial`), rather than
relying on commit dates alone (which would misclassify PRs queued onto older bases). Unless noted
otherwise, latency and compute figures use clean first-attempt passes (`run_attempt == 1`):

- **Wall-clock duration:** `max(job.completed_at) - min(job.started_at)` across active (non-skipped)
  jobs, excluding initial workflow dispatch queue time (typically 2–3s median).
- **Summed runner CPU:** `sum(job.completed_at - job.started_at)` across active jobs, measuring
  total hosted runner minutes consumed per pass.
- **Bottleneck job:** the non-`validate` job with the latest `completed_at` timestamp (the job
  directly governing the final gate).

These are observational historical measurements across changing commits and hosted runners, not
controlled same-commit benchmarks.

## Workload growth vs. CI performance

Comparing only early full-gate wall-clock time (270s on September 6) against late November (280s)
obscures a more than tenfold expansion in verified code and tests offset by four waves of CI
architecture changes:

| Metric | Sep 6 (`E01`) | Nov 7–13 peak (`E11`) | Nov 15–20 low (`E14`) | Nov 28–30 (`E16`) | Change vs. peak / initial |
| --- | ---: | ---: | ---: | ---: | --- |
| Playwright browser suite | 39 decls | 507 decls (696 cases) | 396 decls (443 cases) | 406 decls (443 cases) | **11.4×** vs. `E01` (-36% vs. peak) |
| Server / tooling `test()` decls | 22 / 1 | 489 / 158 | 563 / 196 | 591 / 207 | **26.9× / 207×** vs. `E01` |
| Rust codebase & targets | 0 `.rs` | 37 `.rs`, x64+arm64, systemd | 37 `.rs`, x64+arm64 | 111 `.rs` (4 crates, x64+arm64) | Net expansion (`#437`–`#671`) |
| Full-gate wall median / P90 | 270s / 291s | **484s / 840s** | **246s** / 481s | **280s / 414s** | **-42.1%** median (**-50.7%** P90) |
| Full-gate summed CPU median | 270s | **2,238s** | **1,739s** | 1,904s | **-14.9%** (`#646` low **-22.3%**) |
| Web-only wall median / P90 | 245s (`E02`) | **360s / 409s** | 241s (`E15`) | **229s / 251s** | **-36.4%** median (**-38.6%** P90) |
| Server-only wall median | 90s (`E02`) | **336s** | — | **218s** | **-35.1%** vs. peak |
| All-PR combined median / P90 | 270s | **356s** / 509s | 237s | **216s / 293s** | **-39.3%** median (**-42.4%** P90) |
| `npm-publish.yml` median (5-run job sample) | 268s (`R1`) | **838s** (`R6`) | **409s** (`R8`) | **475s** (`R10`) | **-43.3%** (`R8` **-51.2%**) |

Note: Playwright case counts (`696 -> 443`) are collected runtime cases from the
[test coverage audit](TEST_AUDIT.md); declaration counts (`39 -> 507 -> 406`) count static `test(`/`it(`
calls in `apps/web`.

## Full-gate timeline and step decomposition

### Full-gate PR CI by architectural era (`run_attempt == 1`)

| Era | Milestone | N | Jobs | Wall Med | Wall P90 | CPU Med | Par | Critical-path job (finishes last) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **E00** (Aug 15) | Initial bootstrap | 18 | 1 | 135s | 220s | 135s | 1.0× | `validate` (100%) |
| **E01** (Sep 6–7) | Monolith full `pnpm verify` | 22 | 1 | 270s | 291s | 270s | 1.0× | `validate` (100%) |
| **E02** (Sep 7–19) | `#16`/`#17` Scope gating + PR-only | 68 | 1 | 237s | 449s | 237s | 1.0× | `validate` (100%; drifted to 467s by Sep 18–19) |
| **E03** (Sep 19) | `#111` Parallel jobs + 2 Playwright workers | 8 | 5 | 267s | 288s | 411s | 1.5× | `web` (100%) |
| **E04** (Sep 19–20) | `#131` 2 browser shards | 6 | 6 | 200s | 213s | 477s | 2.4× | `web (2)` (66%), `web (1)` (33%) |
| **E05** (Sep 20–21) | `#138`/`#139`/`#148` Server + independent `sw` | 8 | 7 | 225s | 241s | 630s | 2.8× | `web (1)` (100%, serial `package` tail) |
| **E06** (Sep 21–27) | `#172` 3 browser shards | 22 | 8 | 224s | 237s | 824s | 3.7× | `web (1)` (45%), `web (3)` (40%) |
| **E07** (Sep 27–Oct 9) | `#299`/`#309` SW shell + per-runner PWA cache | 12 | 8 | 270s | 291s | 996s | 3.7× | `web (3)` (58%), `web (1)` (33%) |
| **E08** (Oct 9–10) | `#408` 4 browser shards | 7 | 9 | 274s | 405s | 1,192s | 4.4× | `web (4)` (57%), `web (2)` (28%) |
| **E09** (Oct 10–Nov 6) | `#437`/`#465` +Rust supervisor + systemd | 40 | 9 | 336s | 473s | 1,420s | 4.2× | `web (1)` (90%, Rust+systemd inside shard 1) |
| **E10** (Nov 6–7) | `#583` +Rust script hosts & watchdogs | 1 | 9 | 383s | 383s | 1,625s | 4.2× | `web (1)` (100%) |
| **E11** (Nov 7–13) | `#589` +Standalone x64/arm64 (696 cases) | 10 | 11 | **484s** | **840s** | **2,238s** | 4.6× | `web (1)` (90%), `web (3)` (10%) |
| **E12a** (Nov 14) | `#613`–`#627` Browser audit passes 1–2 | 8 | 11 | 480s | 531s | 2,040s | 4.2× | `web (1)` (100%) |
| **E12b** (Nov 14) | `#629` Audit pass 3 (-36%) + no 41s sleep | 7 | 11 | 394s | 466s | 1,797s | 4.6× | `web (1)` (100%) |
| **E13** (Nov 14–15) | `#638` Shared native + server 2-lane + pkg split | 9 | 15 | 269s | 299s | 1,819s | 6.8× | `package` (44%), `web (4)` (22%) |
| **E14** (Nov 15–20) | `#646` Overlapping shared `pwa` producer | 19 | 16 | **246s** | 481s | **1,739s** | **7.1×** | `package` (47%), `web (4)` (36%) |
| **E15** (Nov 20–28) | `#671` +Rust Tasks ownership (101 `.rs`) | 42 | 16 | 286s | 469s | 1,855s | 6.5× | `package` (61%), `web (4)` (19%) |
| **E16** (Nov 28–30) | `#778`/`#785`/`#793` + late pruning | 18 | 16 | 280s | 414s | 1,904s | 6.8× | `package` (88%), `web (1)` (5%) |

### Step-level median durations across eras (seconds, `run_attempt == 1`)

`PWmax` is the longest Playwright shard step per run; `PWsum` is the sum across browser shards;
`SrvN`/`SrvJ` are `server (native)` and `server (node)`; `NatB` is the shared native Rust build;
`SA` is the standalone archive build and smoke step.

| Era | `PWmax` | `PWsum` | `SW` | `PWA` build | `Srv` | `SrvN` | `SrvJ` | `Pkg` | `NatB` | `SA` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **E01** Monolith | — | — | — | — | — | — | — | **96** | — | — |
| **E02** `#16` Scoped | 110* | 110* | — | 5 | 50 | — | — | **13** | — | — |
| **E03** `#111` Parallel | 190 | 190 | — | 7 | 86 | — | — | 16 | — | — |
| **E04** `#131` 2-Shard | **94** | 177 | 29 | 7 | 86 | — | — | 14 | — | — |
| **E05** `#148`+`#139` | 111 | 211 | 29 | 22* | **59** | — | — | 22 | — | — |
| **E06** `#172` 3-Shard | 113 | 313 | 30 | 27 | 75 | — | — | 23 | — | — |
| **E07** `#309` Cache | 146 | 406 | 29 | 28 | 78 | — | — | 22 | — | — |
| **E08** `#408` 4-Shard | 156 | 527 | 27 | 32 | 76 | — | — | 24 | — | — |
| **E09** `#437` RustSup | 202 | 615 | 25 | 33 | **172** | — | — | **100** | — | — |
| **E10** `#583` RustHost | 197 | 669 | 26 | 29 | **265** | — | — | **167** | — | — |
| **E11** `#589` Standalone | **251** | **718** | 26 | 36 | **269** | — | — | **193** | — | **140** |
| **E12b** `#629` Audit | **136** | **448** | 26 | 36 | **227** | — | — | 194 | — | 138 |
| **E13** `#638` DistNat | 133 | 427 | 27 | 33 | — | **139** | **110** | **60** | 73 | **66** |
| **E14** `#646` ShdPWA | 136 | 430 | 26 | 34 | — | 140 | 129 | 70 | 80 | **30** |
| **E15** `#671` TasksRS | 140 | 450 | 26 | 35 | — | 160 | 139 | 68 | 92 | 30 |
| **E16** `#778`–`#856` | 133 | 436 | 27 | 35 | — | 155 | 144 | 78 | 89 | **29** |

*\*`E02` sub-period drift: as browser coverage expanded between Sep 7 and Sep 19, `E02` full-gate
wall time rose from 231s (Sep 7–12, n=15, `web+sw` 32s) to 467s (Sep 18–19, n=7, `web+sw` 287s).
`E05` `PWA` build growth (7s to 22s) reflects added diagram rendering (`#155`, `#161`) and shell
bundles (`#151`).*

## Causal analysis by optimization lever

### 1. Scope gating and trigger elimination (latency down, compute down)

Avoiding unnecessary runs delivered the largest combined latency and compute savings:

- **`#16` Scope classification and `pkg:assemble` (Sep 7):** [ci-scope.mjs](../scripts/lib/ci-scope.mjs)
  skipped dependency installation, Chromium, and runtime suites for documentation and skill-only
  changes (cutting `docs/prep` runs to 6s in `E02`), added PR concurrency cancellation for superseded
  commits, and switched package verification from `pnpm pkg:build` to `pnpm pkg:assemble` (reusing
  the already built PWA), cutting the `Pkg` step from **96s to 13s (-86%)**.
- **`#17` PR-only CI (Sep 8):** Removed post-merge `push` triggers on `develop` and `main`, shifting
  integration packaging to explicit/automatic release workflows and eliminating duplicate CI runs on
  over 800 subsequent `develop` merges.
- **`#111` Release-preparation fast path (Sep 19):** Version-only `chore(release): prepare` PRs
  (synchronized version bumps plus `CHANGELOG.md`, verified across the complete tree diff) bypass
  runtime suites while release candidates retain full verification. Across 339 clean release-prep PR
  runs, wall-clock median fell from **309s (n=31) to 21s (n=308, -93.2%)**, saving roughly 25 hours
  of PR wait time on release-prep PRs alone.
- **`#138` / `#139` / `#667` / `#793` Progressive narrowing:** Separated `types` from `tooling`,
  exempted browser-spec-only changes from `typecheck`/`pkg:check` and reviewed tooling tests from
  runtime suites, and added [web-dependency-scope.py](../scripts/lib/web-dependency-scope.py) (`#793`)
  to compare committed pnpm lockfile graphs before skipping server, native, package, and standalone
  jobs on web-only dependency updates (replaying `#788` skipped 7 jobs totaling 14m18s of runner time).

Across all 992 clean post-`#16` runs, only **28.6% (284 runs)** executed the full gate; **71.4%** ran
a narrowed scope (`docs/prep` 34.7% at 18s median CPU, `web-only` 25.9% at 898s, `partial` 8.8% at
836s, `server-only` 2.0% at 410s; vs. `full` 1,337s median CPU across eras).

### 2. Parallelization and sharding (latency down, compute up)

When browser coverage quadrupled in mid-September, parallelization traded extra runner setup for
shorter critical paths:

- **`#111` Job parallelism + 2 Playwright workers (Sep 19):** Split `validate` into concurrent
  `tooling`, `server`, and `web` jobs, and isolated mutating specs (`session-rename`, `session-pin`)
  on a dedicated stateful mock server so read-only specs could use `workers: 2`. Full-gate latency
  dropped **-43%** vs. the immediate Sep 18–19 baseline (**467s -> 267s**) with minimal compute
  overhead because in-runner worker concurrency adds no runner setup.
- **`#131` / `#172` / `#408` / `#530` Browser sharding (2 -> 3 -> 4 shards):** Splitting Playwright
  into 2 shards (`#131`) cut `PWmax` from **190s to 94s** and Full-gate from **267s to 200s**.
  Adding a third (`#172`) and fourth (`#408`, `#530`) shard absorbed test growth from 147 to 542
  cases (`#408` cut `web-only` boundary wall time **289s -> 258s**, `-10.7%`, and `PWmax`
  **188s -> 159s**), at a steady marginal cost of ~80–100s setup CPU per added shard.
- **`#139` / `#148` Lifecycle concurrency and independent `web (sw)` (Sep 20):** Running isolated
  server lifecycle contracts at `concurrency=2` cut `Srv` from **86s to 59s (-31%)**. Moving the
  29s service-worker test off shard 2 onto `web (sw)` removed it permanently from the critical path.
- **`#299` Headless shell for `web (sw)` (Sep 27):** Although the 2-run PR sample showed no
  difference, across all 478 clean `web (sw)` runs `--only-shell` reduced Chromium installation from
  **23.0s (n=95) to 17.0s (n=383, -26%)**.

### 3. November reset: test audit, native sharing, and overlapping PWA producer

By `E11` (Nov 7–13), introducing Rust `palmagentd` (`#437`), Linux systemd acceptance (`#465`),
Rust routine/script hosts (`#583`), and x64/arm64 standalone archives (`#589`) pushed Full-gate
latency to its **484s peak (P90 840s, CPU 2,238s)**. Three structural flaws caused this peak:

1. `package` (193s, including Rust compilation + systemd smoke) still executed **serially inside
   `web (1)`** after Playwright shard 1 (~200s), making `web (1)` the bottleneck in **90%** of runs.
2. Each full run compiled **Rust 3 times** (`package`, `standalone` x64, `standalone` arm64) and
   built the **PWA 8 times** (`web 1–4`, `sw`, `package`, `standalone` x64/arm64).
3. Browser cases had grown to **696** (`PWsum` 718s), and Rust activation retained a fixed **41s sleep**.

Three sequential changes on Nov 14–15 reversed the spike and improved both speed and compute:

- **Step 1 — `#613` / `#622` / `#627` / `#629` Test coverage audit (Nov 14):** Removed 253 redundant
  browser cases (`696 -> 443`, `-36.4%`) and replaced the 41s Rust activation sleep with handshake
  synchronization ([test coverage audit](TEST_AUDIT.md)). `PWsum` fell **718s -> 448s (-38%)**,
  `PWmax` **251s -> 136s (-46%)**, `Srv` **269s -> 227s (-42s)**, Full-gate **484s -> 394s (-18.6%)**,
  `web-only` **360s -> 234–241s (-33%)**, and CPU **2,238s -> 1,797s (-19.7%)**.
- **Step 2 — `#638` Independent `package`, shared `native`, and 2-lane `server` (Nov 14):**
  Detached `package` from `web (1)`, moved Rust binary builds into shared `native [x64, arm64]` jobs,
  and split `server` into `server (native)` (Rust check + 5 native integration files) and
  `server (node)` ([run-contracts.mjs](../apps/server/scripts/run-contracts.mjs)). `Pkg` dropped
  **194s -> 60s (-69%)**, `SA` **138s -> 66s (-52%)**, `Srv` **227s -> 139s (-39%)**, and
  **Full-gate wall time plunged 394s -> 269s (-31.7%, -125s)** — the largest single-PR wall-clock
  gain in the repository's history — while eliminating duplicate Rust builds kept total CPU nearly
  unchanged (`1,797s -> 1,819s`, parallelism **4.6× -> 6.8×**).
- **Step 3 — `#303` -> `#309` -> `#646` Empirical evolution to overlapping PWA sharing (Nov 15):**
  - The `#303` experiment rejected a serial shared-build job because cold cache runs paid an extra
    dependency stage plus a 38s scheduling gap (**205s -> 274s**, +69s).
  - `#309` instead cached PWA builds per runner under a full Git-tree key (`HEAD^{tree}`). Across
    **280 eligible runs**, real-world hit rate was only **4.3% (51/1,176 runners)** on first attempts
    (6.3% including reruns), meaning ~95% of PRs remained cold and rebuilt the PWA 4–8 times.
  - `#646` resolved that 95% cold path by starting `pwa` **concurrently with `scope`** (no serial
    `needs: pwa` edge) while all 8 consumers install pnpm dependencies and Chromium in parallel,
    blocking on `ci-pwa` only when test/assembly steps actually need `apps/web/dist`. Across 179
    post-`#646` runs, median consumer artifact wait was **2.0s (P90 13.0s)**, `SA` dropped
    **66s -> 30s (-55%)**, Full-gate hit its post-Rust low of **246s (-8.6%)**, and summed CPU fell
    **1,819s -> 1,739s (-4.4%)**.
- **Shock absorption in `#671` (Nov 20):** Migrating Tasks domain ownership to Rust nearly tripled
  Rust source files (**37 -> 101 `.rs`**), adding +12s to `NatB` (`80s -> 92s`) and +20s to `SrvN`
  (`140s -> 160s`), yet Full-gate rose only **246s -> 286s** (+40s) thanks to the `#638`/`#646` topology.

### 4. Release pipeline and operational reliability

| Phase | Period | PR CI Tot | PR CI Fail% | Rerun% (of passes) | Cancel% | Preview Fail% (`npm_publish` Fail%) |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| **P1–P4** | Aug 15 – Oct 10 | 657 | 9.3% | 4.4% | 8.7% | `R1`–`R4`: 24.2% (`30.9%`) |
| **P5** (`#437`–`#589`) | Oct 10 – Nov 13 | 279 | **15.0%** | 4.8% | 11.5% | `R5`–`R7`: 20.5% (`27.7%`) |
| **P6** (`#613`–`#646`) | Nov 14 – Nov 20 | 132 | 4.3% | 6.2% | 11.4% | `R8`: 15.6% (`33.3%`) |
| **P7** (`#671` Rust Tasks) | Nov 20 – Nov 28 | 232 | 7.0% | **19.0%** | **31.9%** | `R9`: 18.5% (`27.0%`) |
| **P8** (`#778`/`#785`/`#793`+) | Nov 28 – Nov 30 | 124 | **2.9%** | **9.1%** | **17.7%** | `R10`: **7.8%** (**15.4%**) |

*Fail% excludes cancellations (`failure / (success + failure)`). Preview/publish failure rates
correspond to the release epochs `R1`–`R10` across `preview-release.yml` and `npm-publish.yml`.*

- **`#589` / `#598` Standalone Preview + GitHub Pages (Nov 7–13):** Moving Preview distribution off
  npm to signed standalone archives hosted on GitHub Pages removed the 234–345s npm publish and
  registry-propagation step from Preview runs. On `npm-publish.yml`, 5-run job-level medians fell
  from **838s (`R6`) to 520s (`R7`)**, reaching **409s (`R8`)** after `#629`/`#638` and **475s
  (`R10`)** after `#671` (full-population epoch medians: `R6` 857s -> `R7` 512s -> `R8` 424s -> `R10` 474s).
- **`#785` Artifact ID download + propagation retries (Nov 28):** Eliminated transient `Locate this
  run's shared PWA` failures caused by artifact listing/archive propagation lag (0 artifact lookup
  failures after `#785`), helping cut PR CI rerun rate from **19.0% (`P7`) to 9.1% (`P8`)**.
- **`#778` Serialized `develop-merge` queue (Nov 28):** Coordinating PR merges and Preview
  preparation through one queued concurrency group ([merge-develop.yml](../.github/workflows/merge-develop.yml))
  halved merge collisions, cutting PR CI cancellations **31.9% -> 17.7%**, PR CI failures
  **7.0% -> 2.9%**, and Preview preparation failures **18.5% -> 7.8%**.
- **`#811`–`#856` Late November fixture pruning (Nov 29–30):** Consolidated duplicate server,
  release, cache, and scope test fixtures while adding edge-case checks; `server (node)` (~144s)
  and `pkg:check` (~38s) remained roughly constant while increasing defect signal per test.

## Remaining bottlenecks (November 2026 baseline)

Step-level data from `E15`–`E16` (Nov 20–30) identifies three clear next optimization targets:

1. **Full-gate bottleneck — `package` finishes last in 88% of `E16` runs:**
   The critical path is `scope (12s) -> native (x64) (120s; Rust build 108s) -> package (117s;
   packed smoke + systemd 70s)`. While `pnpm` stores are cached, [ci.yml](../.github/workflows/ci.yml)
   has **no Cargo/Rust build cache**, so `native (x64)` (108s), `native (arm64)` (87s), and
   `server (native)` (159s) cold-compile all four crates (`111` `.rs` files) on every PR. Adding
   scoped Cargo dependency/compilation caching directly targets both `Full-gate` and `Server-only`.
2. **Web-only bottleneck — `web (4)` finishes last in 87–95% of runs:**
   Across 112 clean runs in Nov 20–30, Playwright shard durations are skewed: `web (1)` **82.0s**,
   `web (3)` **106.5s**, `web (2)` **113.0s**, and `web (4)` **139.5s** (P90 **159.0s**), +29s
   above the 110.3s shard mean and 1.7× the fastest shard. Duration-weighted spec assignment can
   reclaim ~25–30s without adding runners.
3. **Residual runner pin and Chromium install tail:**
   `web (1)` still carries `matrix.shard == 1 && 'ubuntu-24.04'` left over from before `#638`
   moved systemd acceptance to `package`. As a result, `web (1)` takes **31s** to install Chromium
   (vs. **20s** on `ubuntu-latest` in shards 2–4) and forces `--side-effects-cache=false` and native
   addon rebuilds across the `web` matrix. Separately, across 1,896 full Chromium installs, **1.0%
   (19 installs)** spike to **120–226s** (~4% of 4-shard runs), driving `Wall P90` variance.

## Re-measurement checklist

When auditing a future CI change against this baseline:

1. Stratify runs by **effective executed scope** (`full`, `web-only`, `server-only`, `docs/prep`)
   and **executed job topology** rather than comparing unstratified all-PR averages.
2. Restrict baseline comparisons to **`run_attempt == 1` passes** so manual reruns do not inflate
   wall-clock spans, and report failure/rerun/cancellation rates separately.
3. Report **both** wall-clock median/P90 (`max(completed_at) - min(started_at)`) and **summed
   runner compute**, plus step-level medians (`PWmax`, `NatB`, `Pkg`, `SrvN`, `SrvJ`, consumer wait).
