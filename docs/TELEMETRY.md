# Performance sharing and migration measurements

Palmagent uses optional aggregate performance metrics to investigate regressions and evaluate
backend migration work. Sharing is selected by default. Collection and upload start only after
the signed-in installation owner acknowledges the disclosure. Closing the disclosure leaves
sharing pending. **Settings → Installation → Share performance metrics** changes the saved choice.

The choice lives in `telemetry.json` beside the shared user configuration (`PALMAGENT_HOME`,
normally `~/.palmagent`). It survives application updates and service reinstalls. A missing,
malformed, or unsupported file disables collection. It is separate from `config.json` so retained
older configuration writers cannot overwrite the choice. Processes refresh it within one second;
exporters also check immediately before upload. A settings change clears aggregates and queued
batches and aborts the current web uploader. Requests already received cannot be recalled.
Retained processes from releases that include this contract observe the same preference.
Older releases that predate instrumentation do not collect these metrics.

Development, unauthenticated web runs, and dirty/unidentified builds do not upload. The browser sends one categorized app-open report to its signed-in installation after sharing is enabled.
Backend processes aggregate observations in memory and upload them over HTTPS. A local benchmark never uploads its report.

## Collected fields and retention

Only these resource dimensions are sent:

- Component: web, daemon, application runtime, execution host, or terminal host.
- The actual emitting component's release and implementation (`node` or `rust`).
- OS, CPU architecture, and production/synthetic source.
- Fixed operation and outcome names; a coarse concurrency bucket.

No prompts, conversation contents, code, file paths, repository/task/session IDs, command lines,
raw errors, hostnames, source commits, or persistent installation identifiers are included in
metrics. The public collector retains aggregate metrics for up to 180 days. Capacity limits
can shorten the available history. Preference version 3 records acceptance of client-device
reporting and the 180-day retention policy. Enabling via the API requires both
`retentionDays: 180` and `clientDevices: true`. Earlier opt-outs stay off. Earlier opt-ins
require the updated disclosure before this release starts collecting. A retained process
can continue using its previously accepted policy until a new choice is saved. Native
metrics resume when the retained owner supports the new preference. Uploads continue to
use `/v2/metrics`.
The legacy `/v1/metrics` endpoint and its separate store retain their seven-day limit;
previously collected data is never copied to the longer-lived store.
Received aggregates cannot be attributed to an installation for retrospective deletion.

### Client device categories

Each signed-in page attempts at most one report when sharing and device reporting are enabled.
If the tab detects a [server version mismatch](USER-GUIDE.md#updates) before reporting,
it can send its report on a later settings check once versions match. Reloads and new tabs count as
new opens. Navigation, foreground returns and resizing do not repeat a report.
These counts measure usage by page opens. A person who reloads frequently contributes
more observations.

The browser derives five categories locally from its reported browser identity, touch support,
and viewport width. Device type is phone, tablet, desktop, or other. OS and browser are families. Browser versions include only the family and reported major version
(for example, Chrome 131). Missing or unsupported majors are grouped as unknown.
Viewport width is grouped in CSS pixels (under 640, 640–1023, or 1024 and above).
Categories are approximate, especially with desktop mode or a modified browser identity.
The server receives only the categories. The raw User-Agent string, model, detailed browser version, exact
dimensions, and persistent device identifiers are excluded from the report.

The installation increments a separate `palmagent.client.opens` counter for each category.
For example, a phone open contributes once to `device.phone` and once to its OS category.
Filter to one category prefix when calculating shares. The independent counts do not retain
combinations of device characteristics or attach them to server timings. The resource OS and
architecture continue to describe the emitting server. Install the receiver allowlist for
this counter before rolling out the producer. In Grafana, choose a dimension with **clientCategory**
to see its counts in **Client app opens by category**. The panel estimates counts in one-minute intervals. For each counter it subtracts
the most recent value from the preceding five minutes. It counts the first observed value
after a gap or a decrease in full. This includes one-off reports that already have a
positive value on their first scrape. A scrape outage longer than five minutes can cause
an old value to be counted again. A reset that reaches or exceeds the previous value
between scrapes can hide reports. Read these counts as estimates.

### Connection metadata

The collection service processes source IP addresses for network access and request limits.
Its ingress keeps rate-limit state in bounded memory; it does not write client IP addresses
to its access logs or performance metrics. Only the ingestion protocol's required request
headers are forwarded to the internal collector. IP, location, cookie, authorization, and
arbitrary custom headers are not forwarded.

Cloudflare fronts the public endpoint and also processes connection metadata, including IP
addresses, under its [privacy policy](https://www.cloudflare.com/privacypolicy/).
The 180-day aggregate-metric retention is not a retention promise for Cloudflare's logs
or security processing. This service does not provide complete anonymity.

Operators must verify the relevant Cloudflare account and zone settings before making a
specific provider-retention claim. Review Logpush exports and their destination retention,
Logpull retention where available, Logs Engine storage, and security-event retention separately.
An unavailable API or missing permission means unverified, not disabled.
[Logpull's retention flag](https://developers.cloudflare.com/logs/logpull/enabling-log-retention/)
only controls Logpull; disabling it does not establish that Cloudflare keeps no other logs.
Keep account details and verification receipts outside this public repository.

Preserve ingress IP-based abuse limits when changing header handling. Cloudflare's
[Remove visitor IP headers transform](https://developers.cloudflare.com/rules/transform/managed-transforms/reference/#remove-visitor-ip-headers)
changes headers sent to the origin; it does not remove IP processing at Cloudflare.
Changing it can also alter origin rate limiting and affect other hostnames in the zone.

### Metric format

`packages/shared/src/telemetry-contract.json` owns cross-language histogram boundaries, operation
names, and buckets. TypeScript and Rust consume the same artifact. Histograms use seconds, bytes,
or CPU cores (1 = one fully utilized core); monotonic counters and histograms are exported as
deltas. Unknown dimensions are rejected by the receiver. A random batch UUID supports bounded
retry deduplication and is never exported into metrics.

## Measurement boundaries

| Metric / operation | Measured boundary | Interpretation |
| --- | --- | --- |
| `image.capture` | Saving a linked reply image, including a provider lookup when needed | Counts attempts, including retries. Cached previews and explicit delivery receipts skip capture. `unavailable` includes missing or unverified files, `rejected` covers format and size limits, and `error` includes storage failures. |
| Other `http.*` | Hono request handling to response creation, including awaited work | API groups, not individual URLs; excludes SSE lifetimes and response network transfer |
| `http.read.usage/transcript/changes/steps/details` | Selected GET handling in Node or Rust, before auth through response creation | Includes auth, validation, reads and encoding; excludes socket transfer and browser rendering |
| `read.queue.usage/transcript/changes/steps/details` | Direct Rust read-pool admission through acquisition of a worker | Records successful acquisition, immediate rejection, timeout, failure or cancellation; excludes auth/task lookup and worker execution |
| `event.deliver` | Event callback enqueue through completion of its SSE write | Server queue/write latency, not browser render time; concurrency is queued frames |
| `storage.queue` | Execution persistence submission to the serial write attempt | Local queue delay; one serial writer |
| `storage.write` | Each execution adapter write attempt, including any journal round trip | Track successful and failed attempts separately and exclude the retry wait |
| `execution.start` | Synchronous provider runner start call | Host dispatch cost, not model time or provider readiness |
| `terminal.start` | Terminal host initialization through shell readiness | Excludes time before this host begins initialization |
| `daemon.*` | Native request dispatch through completion, including lifecycle waits | Native daemon work; status/telemetry polling excluded |
| `routine.create/update/remove/run/stop/read` | Native serialized command handling after dequeue through result creation | Excludes queue wait, HTTP transport and retained invocation duration; stop is a request attempt, including reconciliation retries |
| `routine.queue` | Native command submission through owner dequeue (or immediate admission rejection) | Excludes health and pending-state probes; accepted work remains measured after caller disconnect |
| `routine.poll` | One native scheduling/reconciliation pass, including persistence attempts | A successful pass means it returned; individual persistence failures remain in `routine.storage.write` |
| `routine.storage.write` | Each native routine repository write or complete transaction attempt | Includes SQLite busy timeout, admission and result persistence; excludes retained script execution |
| Process CPU | CPU seconds / elapsed wall seconds, sampled every 15 seconds | Self process only; excludes model CLI and shell children |
| Process memory | Current resident set, sampled every 15 seconds | Self process only; not maximum RSS or whole installation memory |
| Node event-loop delay | Lateness of a 100 ms timer | Distribution of timer delays; not a Rust metric or a request latency |
| SQLite busy retries | Busy attempts in execution persistence | Scope does not include every SQLite operation in the web process |

HTTP groups distinguish agent installation reads/writes (`http.agents.read/write`),
provider account-limit reads (`http.agents.limits`), model catalog (`http.models.read`),
skills (`http.skills.read`), Palmagent update settings/actions (`http.installation.read/write`),
and other settings (`http.settings.read/write`). Existing task, Space, routine, terminal,
and health groups remain unchanged; other requests use `http.request`. These are fixed
operation names, never URLs, provider homes, query strings, or identifiers. Task and agent
SSE endpoints and telemetry settings are excluded. Update the receiver's operation allowlist
before releasing a producer with new names; a strict older receiver rejects unknown operations.
Older releases retain their original groups, so category counts are not directly comparable
across the classification change.

For selected `http.read.*` operations, concurrency is the number of in-flight requests across those five GET routes in that listener. Direct `read.queue.*` observations retain the same arrival-time bucket. Other HTTP operations and web resources use all in-flight non-streaming HTTP requests. For the Rust daemon it is
open control connections; for the application runtime it is active admitted script routines
(sampled before a command/pass, with at most four slots). Execution and terminal hosts each represent one invocation.
These load definitions differ by component: compare like components. Provider response time is
not labeled as Rust execution time. If an operation moves into Rust while the web caller remains
Node, its end-to-end web metric remains Node; add a native observation at the moved boundary.

The Rust daemon and application retain bounded cumulative snapshots locally. The web exporter establishes a
baseline on attachment and converts subsequent snapshots to deltas using each native owner's own
release. A web restart never replays retained counters. Missing telemetry on an older native owner
means unavailable native measurements, not zero use or inferred Node measurements.

The Rust terminal host sends its startup and subsequent CPU and memory
histograms through the private application socket. It drains each interval
once and retains its own release identity. The application holds up to 16
batches in memory until the web exporter reads them. Both check the consent
revision. The exporter accepts only the three terminal measurements and
drops stale batches. A restart or a short invocation can lose a sample.
The compatibility Node host retains its independent exporter.

## Compare migration stages

Generate the Grafana provisioning artifact with:

```sh
node scripts/generate-telemetry-dashboard.mjs > /tmp/palmagent-migration.json
```

The **Palmagent migration performance** dashboard requires the Prometheus data source UID
`palmagent-prometheus` for the 180-day store. The **Retention store** selector can
also use the separate legacy seven-day data source (`palmagent-prometheus-legacy`).
History starts when each store first receives data; enabling longer retention does
not create earlier observations. Narrow the component/release/time selection if a
long-range query exceeds the collector's bounded query budget. Select one component, operation, outcome, OS, architecture, and load
bucket. The architecture selector lists observed values for the selected operation,
component, OS and source in the dashboard time range. Then choose baseline/candidate components, releases and their actual implementations. The two component selectors allow the same public read to be compared across Node web and Rust application, without mixing their resource totals. Panels include
sample counts, p50/p95/p99, observed operation rate, errors, CPU, memory, and contention.
Quantile comparison panels require 30/100/1000 observations respectively. Empty panels mean
insufficient or unavailable observations, not zero latency.

Keep the logical measurement boundary and units unchanged when replacing an implementation.
Changing histogram boundaries or operation semantics needs a new metric/operation name and
coordinated receiver support. Never merge incompatible histograms into the same series.
Retained releases can coexist: use the producer's version rather than the current web version.
Native daemon status adds optional telemetry metadata without changing existing commands or
required response fields. Old clients ignore it and new collectors tolerate its absence.

Production comparisons are observational. Hardware models, payload size, provider behavior,
sampling, and installation mix can still differ within a cohort. A difference between today's
Node web and Rust supervisor measures different work and is not evidence of a Rust speedup.
Use production trends to locate candidate improvements, then repeat a controlled workload.

## Repeatable local comparison

Use two clean identified builds in isolated loopback validation installations on the same machine,
with the same immutable fixture data and resource limits. Disable sharing in the validation
installation; these local reports remain separate from production metrics. For authenticated
fixtures, supply the session cookie through `PALMAGENT_BENCH_COOKIE`; it is never saved in reports.

```sh
node scripts/benchmark-performance.mjs --url http://localhost:4000 \
  --fixture tasks-v1 --scenario tasks --requests 1000 --concurrency 4 --rounds 5 \
  --out /tmp/baseline.json
# Switch the isolated validation server to the candidate build, retaining the same fixture.
node scripts/benchmark-performance.mjs --url http://localhost:4000 \
  --fixture tasks-v1 --scenario tasks --requests 1000 --concurrency 4 --rounds 5 \
  --out /tmp/candidate.json
node scripts/benchmark-performance.mjs --baseline /tmp/baseline.json --candidate /tmp/candidate.json
```

`health` is also available as a minimal request scenario. The task scenario reads the task-list
endpoint; it does not call an AI provider or mutate tasks. Reports capture the build, workload
revision, fixture revision/count, concurrency, machine class, client Node version, per-round
latencies, throughput, and response size. No response content is saved. A failed request,
changing fixture count, or changed server build aborts the run. Comparison rejects different
machine/workload contexts and reports median per-round deltas. Lower latency and higher throughput
are desirable; these deltas are not a significance test. Repeat A/B/A runs without other workloads.
Fixture content equality and identical resource limits remain the operator's responsibility.

## Failure and overhead limits

Collection does not wait for the network. Each Node process retains at most 128 aggregate streams
and eight upload batches of at most 32 points / 64 KiB each. Overflow drops optional samples.
Node hosts also attempt a non-blocking upload after startup so short invocations need not wait for the periodic batch. Very short invocations can still exit before delivery; use the local benchmark to check this sampling bias.
Regular uploads run about once per minute with jitter; requests time out after five seconds,
do not follow redirects, and retry at most three times with the same UUID/body. Queued data
expires after ten minutes. There is no disk spool and shutdown does not wait to upload.
The daemon retains at most 32 native streams and the application runtime at most 128; both
reset their epochs every ten minutes. Web attachment establishes separate baselines for each
owner, so a web outage or restart can lose samples and never replays retained history.
Receiver outages and process restarts can lose measurements. Monitor collector rejection and
capacity panels before interpreting a change in observed sample volume as a product change.

### Script-runtime migration boundary

The retained Go scheduler handles definitions, deadlines, admission, history and
completion persistence. The Rust application issues serialized commands, executes
host operations and exports `palmagent.application` observations with
`runtime.implementation=rust`. The existing `routine.poll` label measures a
reconciliation pass triggered by a deadline or notification. It does not indicate
an idle polling loop. A `routine.storage.write` observation is the duration of
a Go write attempt returned with its command receipt. The application keeps
the original consent epoch and discards stale observations.

The web exporter reads bounded snapshots from the private `/telemetry` endpoint
every 15 seconds when sharing is enabled. Collection and health checks are
independent of serialized routine commands. The Rust resource samples cover
only the application process. Include the Go scheduler, retained hosts,
watchdogs and user commands separately when comparing total CPU or memory.
Older retained invocations can still use their original Node hosts.

The loopback benchmark accepts `--scenario routines` and checks the routine
count throughout each run. This measures the selected committed read route.
It cannot establish provider latency or script execution speed.

### Checking collection coverage

Check the production source for active web, daemon and application CPU samples. Verify
**Host starts by release** during known execution and terminal activity. The packaged
server and both retained hosts must each embed their own clean build identity. Check
the actual retained release before attributing a gap to the current package.
The host-start and reply-image panels use the same sparse counter estimates as app opens.
Do not infer lost data solely from idle terminals or a lack of image captures.

Monitor sustained batch rejections and missing resource samples alongside collector
health. Validate the receiver against every operation in the shared contract before
rolling out a producer. Use synthetic observations to check admission independently
of opt-in activity, and keep the dashboard provisioned from the matching generator.

### Receiver compatibility

Update the receiver operation allowlist and regenerate the dashboard for `image.capture`.
The web producer sends these points in a separate batch so an older receiver can still
accept other operations. Image bytes, paths, digests and session identifiers stay local.

Deploy the additive `palmagent.application` service and `routine.*` operation allowlist from
`packages/shared/src/telemetry-contract.json` to the receiver before rolling out an instrumented
application. Histogram boundaries, units, consent and retention are unchanged. Keep existing
service/operation entries so retained releases remain accepted. Update the generated dashboard's
component selector as well. Verify a synthetic native batch separately from production observations;
receiver acceptance does not prove the new application version is installed or actively exporting.

### Direct Task read measurements

The coordinator and optional direct Rust listener emit the five fixed
`http.read.*` operations as `palmagent.web` / `node` and `palmagent.application` /
`rust` respectively. Direct Go responses bypass both handlers. Those paths
therefore have different coverage. Use the same external client clock for
all requests and include Go processes in resource measurements. Never
attribute a change in coordinator sample volume to a change in total load
without checking route selection. Older releases used broader operation groups.

HTTP outcomes are `success` (below 400), `client_error` (4xx, including rejected authentication),
`unavailable` (503), and `error` (other 5xx). Dropping an unfinished Rust handler future records
`cancelled`; it does not mean every browser disconnect cancels server work. Response-ready time
excludes socket transfer. Select `success` when comparing successful-read latency, and include
all outcomes when inspecting failure fractions. A 503 can have causes other than queue pressure.

The histogram count of each `read.queue.*` operation is also its admission-attempt count.
`success` means a worker was acquired, `rejected` means the bounded queue was full, `timeout`
means its wait deadline expired, and `error` means the worker pool was unavailable. A cancelled
wait records `cancelled`. Once admitted, a worker keeps its lease until completion even if the
caller disappears; this does not add a second queue outcome. Request and queue totals can differ:
authentication and validation failures never enter a read pool. These queue metrics exist only
on the direct Rust path, not on private mediated reads.

Deploy the additive operation and outcome allowlists from `telemetry-contract.json` to the
receiver before deploying the new producers, preserving old names and the existing cardinality
limits. Refresh the generated dashboard selectors. Verify both synthetic receiver admission and
real production export separately; neither a passing local test nor a collector accepting a
synthetic batch proves production collection.

No URLs, query strings, task IDs, cookies or response bodies enter these observations. The same
sharing preference, immediate export gate, bounded in-memory aggregates and non-blocking upload
apply. Collection is best effort: contention, stream limits, restarts and export outages can drop
samples. Resource samples still cover all work in their process and have the component-specific
load definitions above, not an allocation to an individual read route.

Compare the same event corpus and cache state, distinguishing a first read after a revision change
from an unchanged cached read. Keep the five-route mix and concurrency comparable, use enough
observations, and combine participating process CPU/memory when assessing resource savings.
