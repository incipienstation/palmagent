# Retained output from provider callback to browser history

On 2026-12-30, the [Go journal and Task gateway](../RUST-MIGRATION.md)
delivered isolated text and backlogged output faster in this test.
At 50 events per second the earlier Node and Rust backend used less CPU
and had a lower median p95. Idle memory increased. The comparison measures
a change in architecture, batching and I/O on one host. It cannot isolate
the effect of a programming language.

## Compared revisions

| Label | Execution and delivery path |
| --- | --- |
| [Node + Rust](https://github.com/incipienstation/palmagent/commit/a8787b0f6e312365e5240662935ddf59a72fd43b) | Node execution journal and HTTP, Rust Task commands |
| [Earlier Go](https://github.com/incipienstation/palmagent/commit/544343a5d5cf9ab366e43e9708984de865d68e42) | Node execution journal, Go Task owner and gateway |
| [Go journal](https://github.com/incipienstation/palmagent/commit/42915d89f898a428f7893b173440d66742d3cac0) | Ordered asynchronous journal writes, Go Task owner and authenticated snapshot reads |

All three ran the same [browser client](../../apps/web/src/pages/conversation/model/useTaskStream.ts)
from the last revision. The browser tracked one active history request at a time
and could apply several sequences at once. On the new path the host started the first write immediately.
It could keep accepting callbacks while a write was in flight and
group compatible waiting text. Each event retained its own sequence.

## Latency and throughput

Values are milliseconds from entry to the provider callback group through the
first browser cache update containing each event. Each cell shows the median
of six trial p95 values followed by their minimum and maximum, rounded to ms.
The single event uses its observed latency. For ten events p95 is the maximum.

| Offered load | Events in each trial | Node + Rust | Earlier Go | Go journal |
| --- | ---: | ---: | ---: | ---: |
| One event after idle | 1 | 620 (456–707) | 550 (333–895) | 40 (28–70) |
| One every 200 ms | 10 | 913 (860–958) | 881 (259–919) | 44 (40–71) |
| One every 20 ms | 150 | 107 (92–158) | 155 (128–275) | 116 (85–128) |
| One every 1 ms | 1,000 | 3,989 (3,506–4,552) | 8,165 (6,746–10,115) | 318 (208–1,062) |
| Ten every 10 ms | 3,000 | 18,727 (16,828–23,562) | 46,735 (43,828–48,062) | 206 (147–834) |

Some producers fell behind their offered rate. The following medians show
the rate through the final journal acknowledgement, with at least one period
allowed for the last group. Latency from the scheduled time includes that
producer backlog. These are finite input runs with a target of 1,000 events/s.
The maximum sustained rate remains unknown.

| Case | Metric | Node + Rust | Earlier Go | Go journal |
| --- | --- | ---: | ---: | ---: |
| One every 1 ms | Recorded events/s | 252 | 240 | 993 |
| One every 1 ms | Scheduled p95 in ms | 5,614 | 9,067 | 328 |
| Ten every 10 ms | Recorded events/s | 235 | 243 | 999 |
| Ten every 10 ms | Scheduled p95 in ms | 24,128 | 48,148 | 206 |

All 74,898 measured events matched in the journal, Task event log and final
browser text. The Task and browser cursors reached each target. There were
0 failed change reads in 490 attempts on Node + Rust, 3 in 466 on earlier Go
and 0 in 771 on the Go journal. The three HTTP 503 responses recovered on retry.
More frequent delivery can lead to more reads even when total CPU drops.

## Resource costs

CPU is the sum of user and system milliseconds through catch-up for the API,
execution host, native Task process and any separate journal process. The
clock resolution is 10 ms per process. Memory is the sum of proportional
set sizes (PSS) in MiB sampled after each case. Values are medians across
the six trials. These samples exclude Chromium, the load driver, supervisor
and unrelated services. They do not measure peak or whole-installation use.

| Case | Node + Rust CPU / PSS | Earlier Go CPU / PSS | Go journal CPU / PSS |
| --- | ---: | ---: | ---: |
| 3 s idle after warm-up | 10 / 230.9 | 5 / 243.3 | 0 / 249.4 |
| One every 200 ms | 95 / 231.7 | 150 / 242.0 | 110 / 249.3 |
| One every 20 ms | 1,005 / 250.8 | 1,270 / 254.7 | 1,225 / 250.1 |
| One every 1 ms | 4,055 / 276.8 | 6,505 / 280.7 | 585 / 259.7 |
| Ten every 10 ms | 16,510 / 416.2 | 36,180 / 334.6 | 1,900 / 267.2 |

At 50 events/s, changes were usually available for immediate delivery.
All three served a similar number of change requests (58, 57 and 59).
Against Node + Rust the Go journal used 22% more CPU, with a 9% increase
in median p95 and overlapping trial ranges. The Go Task and journal processes
used medians of 625 and 235 ms of CPU for that case. Idle PSS rose by 18.5 MiB.
A short idle interval below clock resolution cannot establish zero cost.

## Four readers on the Go journal

In a separate three-trial check, four independent Chromium contexts
subscribed to the same Task. Hold the fourth context's first change fetch
until the other three have applied the final event, then let it catch up.
Run both cases in order after warm-up. Each reader must finish with the
same cursor and exact text. This simulates delayed consumption at the
browser. It does not simulate a blocked TCP socket.

| Load | Median p95 across nine unblocked readers | Fourth reader catch-up after release |
| --- | ---: | ---: |
| One every 20 ms, 150 events | 223 ms | 9.5–16.7 ms |
| Ten every 10 ms, 3,000 events | 355 ms | 35.7–44.5 ms |

The first three readers finished independently in every trial. All 37,800
event deliveries were verified with no failed change reads. One journal
write encountered a busy database and recovered after a retry. The additional
browser work shares the same host. Keep these numbers separate from the
single-reader comparison.

## Test procedure and limits

- Use a shared four-CPU Linux ARM64 host, Node 24.21.0 and Chromium 151.0.7922.34.
  Build release executables for each revision. Start fresh server, execution,
  native and browser processes for each trial. Run each permutation of the
  three versions once. Keep the order of workloads fixed within each trial.
- Use a disposable database and authenticated loopback HTTP on one Task.
  Start the execution host directly with a synthetic provider. Exercise
  journal persistence, Task projections, SSE and real browser change requests.
  Exclude startup, model inference, the external network and painting.
- Emit 32 ASCII bytes per event, including its ordinal, with a new message ID
  every 64 events. Warm with 250 events. Allow 250 ms between cases and
  three additional seconds before the isolated update. Retain earlier content.
- Timestamp the callback group and the first transcript cache update covering
  each sequence using the same host clock. Use the nearest rank within a trial.
  Check exact sequence and text, final cursors and at most one concurrent
  change read. Preserve failed attempts in the counts.
- The shared host was busy. Scheduling and database contention vary between
  trials. Use the ranges when evaluating a change. The three-version comparison
  covers one subscriber. The four-reader check covers only the Go journal.
  Test real provider traffic and slow networks before setting a latency objective.

## Release builds and edits

Measured the two revisions that already ship both native executables.
Times are wall seconds and sizes are uncompressed MiB. Each edit shows
the median and range of three rebuilds. Each cold build was run once.

| Revision | Routine edit | Queue edit | Cold Rust / Go | Rust / Go size | Combined size |
| --- | ---: | ---: | ---: | ---: | ---: |
| Earlier Go | 56.21 (55.08–57.71) | 1.75 (1.45–2.79) | 187.9 / 60.6 | 4.52 / 10.38 | 14.90 |
| Go journal | 2.20 (1.99–2.44) | 1.84 (1.72–1.87) | 194.3 / 62.6 | 4.46 / 11.00 | 15.46 |

The same routine timeout validation message moved from Rust to Go.
Rebuilding only the affected executable took 96.1% less wall time.
A queue message edit stayed in Go in both revisions. The two binaries
together grew by 576 KiB (3.8%). The comparison excludes the daemon,
Node, browser files and packaging. It measures these edits and components,
without predicting the size of a full archive or the time to rebuild it.

Build isolated source copies with warm dependency caches and separate
empty compiler output directories. Use Rust 1.94.0 and Go 1.27.5. In each
copy run the following commands, then rebuild only the affected executable
after changing the error text. Check that each edit changes the binary hash.

```sh
cargo build --release --locked -p palmagent-runtime
(cd apps/task-watch && CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false -ldflags="-s -w" -o palmagent-api ./cmd/palmagent-api)
```

## Direct journal projection

A second experiment on Linux ARM64 compared the installed Go API from
[alpha.240](https://github.com/incipienstation/palmagent/commit/abb52770)
and its matching source adapters with the implementation of
[direct journal projection](../decisions/0030-project-retained-executions.md).
Both versions already used Go. The comparison includes the writer progress
signal, projection and stream changes together.

The same browser hook consumed events from a synthetic provider in a
retained execution host. A callback supplied 32 characters and changed
message identity every 64 events. Each of six interleaved runs per version
checked exact text, ordering, raw and visible cursors and a single in-flight
history request. All 49,932 measured events matched. Exclude warm-up.
Times below are medians across runs. Parentheses give the range of trial
p95 values in milliseconds from callback to browser cache. CPU is summed
milliseconds for the coordinator, Task owner, host and host journal over
one workload, excluding Chromium.

| Offered events/s | Events | alpha.240 p95 | Direct p95 | alpha.240 CPU | Direct CPU |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5 | 10 | 40 (23–62) | 35 (25–83) | 120 | 105 |
| 50 | 150 | 103 (70–169) | 87 (65–219) | 1,220 | 1,060 |
| 1,000 individual | 1,000 | 385 (239–911) | 102 (82–274) | 600 | 730 |
| 1,000 in groups of ten | 3,000 | 145 (94–495) | 107 (86–186) | 2,260 | 2,465 |

At one callback per millisecond a busy SQLite writer could delay the final
barrier for most of the run. The progress signal let the browser read a
median of 21 pages instead of 12. This used more CPU. Neither the small
sample at 5 events/s nor the overlapping ranges at 50 establish a general
latency improvement. This was a shared machine with variable load.

The stripped API grew by 64 KiB. With a warm compiler cache, five isolated
queue-message edits per version took a median of 5.32 s and 5.52 s from
the build command through a fresh server responding to health and Task
requests. Both used the same Go build flags. The old source launch required
an explicit build. Development now includes that build. These measurements
do not establish a faster edit cycle or a smaller installation.

### Reconnects

A separate paired run kept both versions active. Chromium alternated the
order of authenticated connections, consumed the first data frame, checked
the scope and closed the stream. Each cell covers 160 connections after
eight warm-ups. Values are p50 / p95 milliseconds. The larger inbox added
64 idle Tasks to the active Task.

| Tasks | Subscription | alpha.240 | Direct |
| ---: | --- | ---: | ---: |
| 1 | Inbox | 11.8 / 30.6 | 12.5 / 41.6 |
| 1 | Detail | 13.6 / 35.4 | 13.3 / 49.1 |
| 65 | Inbox | 6.5 / 19.3 | 7.7 / 21.7 |
| 65 | Detail | 7.2 / 21.8 | 7.4 / 21.6 |

All 1,280 measured frames matched their expected scope. The two sizes ran
at different times. Both versions had multi-second outliers. The direct
path in that revision selected committed data after metadata registration
and still incurred the private route handshake. This experiment showed no consistent
reconnect improvement.

## Shared project metadata

On 2027-01-01, two Linux ARM64 trials paired the [previous gateway](https://github.com/incipienstation/palmagent/commit/97ae9b9a2463bbef8a527dc52dfa1858b2ca43de)
with the [shared metadata gateway](https://github.com/incipienstation/palmagent/commit/6cefd0ce4b7b3f13343e99e7bf6e03c62ab768e7). Run 1 used
the implementation before feed reconnection and release label handling
were finalized. Run 2 used the final gateway. These are source fixtures
with the private coordinator and an authenticated Go listener on loopback.
They use Node fetch, so their absolute times are separate from the
Chromium results above.

Both servers stayed up. The client alternated request order within pairs,
opened an inbox using snapshots and Task changes or a Task transcript
stream, verified the first data frame and cancelled. The fixture contained
one idle project Task. Each revision had eight warm-up requests followed
by 160 samples per scope.
Time from request to the first parsed Task snapshot is in milliseconds,
shown as p50 / p95.

| Run | Subscription | Previous | Shared |
| --- | --- | ---: | ---: |
| 1 | Inbox | 11.56 / 39.91 | 5.85 / 25.67 |
| 1 | Task | 12.00 / 54.79 | 8.92 / 31.19 |
| 2 | Inbox | 44.03 / 137.78 | 22.06 / 69.13 |
| 2 | Task | 46.82 / 140.91 | 30.26 / 101.53 |

Each run then kept 32 inbox and 32 Task connections open together
and published one title change. All 64 received the title in each build
in both runs. The previous gateway held 64 coordinator responses for
these readers. The new gateway used one shared duplex feed and zero
per-browser coordinator streams.
Both versions already used Go for the public listener. Using Go 1.26.0,
CGO disabled and the same stripped build flags, the API grew from
11,141,282 to 11,403,426 bytes.

Host contention varied substantially. The result demonstrates the removed
handshakes and lower first-frame times in these small trials. Sustained
output throughput, browser rendering, large inboxes, total installation
size and the cost of external providers require their own measurements.

## Retained shell host

The [terminal smoke scenario](../../scripts/lib/pkg-smoke-terminal.mjs)
ran with a fresh private registry, an 80 by 24 login shell, a writer claim,
a marker printed by the shell and a second viewer after detach. Six pairs
alternated which host ran first on the same Linux ARM64 machine. The
two hosts were the existing minified Node entry point and the optimized
Rust artifact
from the [implementation PR](https://github.com/incipienstation/palmagent/pull/1238).
Each launch verified the host PID and restored marker.

| Host | Spawn to first viewer snapshot, ms | Host PSS, KiB |
| --- | ---: | ---: |
| Node | 1,398 (761–2,713) | 38,270 (37,654–39,097) |
| Rust | 144 (91–252) | 4,076 (3,856–4,272) |

Each cell gives the median and range. All 12 detach and restore checks
passed. The harness checked readiness and snapshot arrival at 25 ms
intervals under heavy shared load. It sampled the host’s proportional
set size 250 ms after reattachment, excluding the child shell, daemon,
web process and browser. The comparison did not measure typing latency
or terminal throughput.
