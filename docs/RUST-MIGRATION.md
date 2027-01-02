# Native backend migration

On daemon installations, write product policy in the [owner of the affected
state](decisions/0025-backend-ownership.md). Keep provider and host interfaces
behind explicit ports. Use [the runtime contracts](decisions/0026-runtime-boundaries.md)
to choose a transport and recovery rule. Compare latency, resource use, edit
time and release size separately. See the [measured streaming and build
tradeoffs](performance/backend-stream.md).

## Current ownership

| Behavior on daemon installations | Authority | Remaining adapters |
| --- | --- | --- |
| Public HTTP listener, handoff, canonical Task snapshots, metadata and history delivery, direct reads, login proofs, terminal WebSockets and session activity | Go Task gateway and writer | One private coordinator feed for non-journal changes, compatibility routes and browser login endpoints |
| Base schema, metadata edits, pull request refresh, creation with dispatch, queue, run and command admission, approval and answer receipts, recovery, projections and event cursors | Go Task owner under the API lease | TypeScript provider handles, shared sessions, credential discovery and historical projection repair |
| Retained reservations, capacity, launch descriptors, ordered journal, command claims, receipts and process-exit observation | Go journal in the Task owner and the independent Go execution host | TypeScript provider SDKs, protocol decoding, file materialization and calls to the daemon launcher |
| Pinky threads, account transitions, reminder deadlines and receipts, Brain decisions, worker jobs, report deadlines and memory | Separate Go thread owner and compatible execution journal peers | TypeScript context assembly, provider calls, tool execution, message text, memory review and notification requests |
| Routine definitions, calendar, capacity, admission, cadence, pending Task requests, delivery receipts and history | Go scheduler sharing the application lease | Rust application HTTP and host operations, TypeScript invocation of Task creation |
| Retained script execution, stop and result files | Rust routine host | Older retained releases may use their original Node host |
| Space catalog writes and discovery matches, attachment storage, expiry and downloads, push subscriptions and delivery, device lists and revocation, sessions, credentials and GitHub bindings | Go Task owner | TypeScript filesystem discovery, preferences, external integrations and login orchestration |
| Release preparation, activation, supervision and watchdogs | Go installation policy, Rust signed package preparation, daemon and application | CLI installation lock, provisioning, shared wire contracts, host operations and retained update drivers |
| Linux terminal PTY, screen, client sequencing and writer control | Rust terminal host selected by the retained release | Go WebSocket authorization, TypeScript registry service and legacy Node host |
| PWA, shared models, provider-specific tools and remaining installation and Space operations | TypeScript | Native process supervision and the selected persistence ports |

The API starts the release-matched binary from the integrity manifest.
[Linux development](performance/task-stream.md#go-api-in-development)
builds the Task and Pinky owners by default. Independent execution hosts and
retained routine scheduling still require the daemon. Source-only tools and
legacy launch modes can use local adapters. Select one writer per database.

## Read routing

The [Go gateway](decisions/0027-go-snapshot-reads.md) can return canonical
project Task lists and details, transcript pages, changes, steps, activity
details, usage and Routine reads directly. The same committed snapshot checks session lifetime and
revocation, Task scope and data. For canonical project Task and history
lookups, the gateway can return 404 when that snapshot proves the Task is absent.
The writer can refresh activity for a canonical session before the final
read. A busy writer, an ambiguous cookie, a Task with a
different origin, a dirty projection or a request outside these routes goes
through the private feature listener with its ordinary checks. Pinky keeps a
separate database and private reader. The public route never chooses a database
or accepts a private reader command. Project lists exclude Pinky rooms.
Read the queue and metadata together. Expose only pending public entries
and omit delivery fingerprints, edit tokens and device details.

Canonical project attachment requests check the session and Task in one snapshot. The
Go gateway verifies the file before streaming the requested byte range.
Mediated reads use the private Go socket. TypeScript handles compatible file paths,
repairs historical dirty projections and validates shared response shapes.
The Go owner initializes the shared schema, additive columns, grant
invalidation, queue index, triggers and data marker in one transaction.
Transcript pages retain the 30-item and 256 KiB budgets, continuation key and
revision, tombstones and 50-step activity pages. Activity details preserve the
full inclusive tool range.

## Live metadata and delivery

The [gateway](decisions/0031-share-task-metadata.md) opens its public listener
after the coordinator establishes a private, duplex metadata connection.
Changes to Tasks, limits, updates and other reads cross it once for all
canonical project browsers. Each distinct open Task can request one account
observer. The gateway registers the reader before checking the initial
snapshot, rechecks the committed head and enforces session expiry even when
idle. Queue overflow closes the affected stream. Losing the feed closes its
streams so clients reconnect and recover. The coordinator reconnects with
bounded backoff. Compatibility requests and requests during recovery can
still use private per-client streams.

The coordinator consumes a single-use reauthentication grant before a
device change. The Go writer checks the caller again and excludes the
current session from targeted revocation. Logout on all devices still
invalidates the authentication epoch.

The project owner loads the existing VAPID pair. An unreadable key file
stops configuration to avoid silently orphaning clients. Notification
requests enter a bounded queue. Delivery is best effort. Only a matching
subscription is removed on HTTP 404 or 410. Local source mode without Go
keeps the development sender.

## Direct public read experiment

An independent, opt-in Rust loopback listener can serve five GET routes and
routine definition writes. It authenticates against the same committed
sessions. It rejects dirty projections and sends routine commands through
the application to the same Go scheduler. The feature requires the
`taskReadHttp: 1` and `routineWriteHttp: 1` capabilities. It is disabled by
default. See [routing and rollback](performance/direct-task-reads/README.md).
Reverting the ingress returns requests to the ordinary Go gateway.

## Gates for every slice

1. **Name the behavior and authority.** Identify the existing use case, observable contract,
   persisted records, transaction boundary and single writer. State exactly what remains
   in TypeScript. Do not run competing schedulers or writers during a transition.
2. **Keep the core portable.** Put policy and state transitions in domain code. Put use cases
   and inbound/outbound contracts in application code. Inject time, identity, persistence,
   process execution and external APIs through ports. Keep HTTP, SQLite, filesystem and
   provider mechanics in adapters, with explicit startup and shutdown in composition.
3. **Preserve the boundary contract.** Reuse `packages/shared` wire definitions as the source
   of truth. Verify native projections against representative existing contract vectors.
   Preserve invalid-input behavior, ordering, cancellation and ambiguous-delivery semantics.
   Extend existing tests where they already exercise the boundary.
4. **Transfer ownership with recovery.** Preserve atomic updates, durable admission and
   execution identity. Exercise interrupted startup, owner restart and pending completion
   where relevant. Rollback must select one compatible owner without replaying accepted
   work. Incompatible retained state must fail closed. Product database migrations remain
   in the current bootstrap until their ownership is explicitly transferred.
5. **Pass the harness.** Required CI checks backend architecture. Verify parity and recovery in CI, and
   exercise cases requiring a specific host or existing installation locally. Native CI includes format,
   Clippy, Rust workspace tests and Go checks. Real-process contracts cover the runtime boundary.
   Architecture fixtures must demonstrate rejection of any newly supported bypass mechanism.
6. **Record the result.** Update this inventory when ownership changes. Distinguish local
   evidence, current-head CI, merge, publication and installed behavior. Compare performance
   only under matched workloads and settings using the existing telemetry dimensions.

## Tasks ownership

The installed Go worker owns durable task state, message queue progression, retained
execution coordination, recovery, event batches and conversation projection writes.
The public HTTP, SSE and local session contracts continue to use
the shared TypeScript definitions. The API and CLI adapt requests for the
selected owner. Provider invocation, Space and worktree management, attachment files
and push delivery use dedicated ports.

On daemon-backed installations the API coordinator passes its locked file description to
a release-matched Go worker. The worker validates the lock inode before opening the
product database. Startup prepares the complete attachment list. The execution adapter
installs those handles synchronously, then Go commits recovery before callbacks run.
Linux development uses the Go worker with the configured provider adapter.
The source compatibility command and legacy launch modes retain local readers and writers.

New retained turns persist the journal UUID in the queue before reserving the execution.
A journal from another turn fails attachment. Older queues use their existing retained
lookup. The worker owns queue transitions, dispatch admission, callback fencing and
metadata writes including shared-session control, pending input, approvals and pins.
Task creation can stage attachment rows and files under one native transaction. The same recovered
worker commits Space registration, base-branch changes and removal. The API resolves Git and
filesystem paths and looks up known paths before branch discovery or worker dispatch. The selected writer reuses
the first matching path (creation time, then row ID) or inserts the candidate under one SQLite
write transaction. Only an insertion publishes a registration change. The path index also
supports older catalogs with duplicate paths. Space discovery sends the scanned paths to the
worker in a single read, matching the last registration in creation order for each path. Manual
validation uses the first registration at the resolved path. Filesystem facts are cached separately
from those database reads, so catalog updates are visible even while a scan is cached. Reads and
older releases use the existing catalog schema, so rollback requires no conversion. Space
removal deletes archived tasks, events, approvals and dependent routines atomically.
A provider line commits its event, derived images, task and queue effects, projection and
raw cursor together. Successful compaction commits the queue receipt and display event
before notifying subscribers. Shared-session imports preserve source identities, prefix
hashes and the intermediate display revision for supplemental results.

The coordinator resolves provider and filesystem calls, observes maintenance,
manages live handles and delivers push notifications. The Go writer renders
on the write connection and publishes only after the outer commit. Startup
finishes schema bootstrap and projection repair before serving requests.

Creation commits the Task, queue reservation and visible prompt together.
The scheduler confirms Routine delivery against the original project, agent,
prompt and request ID in its settlement transaction, including after a lost
creation reply. A mismatched success leaves the admission pending.

The dispatch transition commits running status, the raw replay cursor reset and the
queue's runtime-started marker together. The execution adapter can then start the
provider for that run. If the owner dies after the commit, recovery must use retained
execution identity and receipt evidence to determine delivery. A missing receipt
alone cannot authorize a second invocation.

At cutover, close admission, stop the previous Tasks owner, acquire the same
`runtime.lock`, reconnect retained execution identities, and commit recovery before
opening admission. Keep provider callbacks buffered during recovery so replay cannot
start another run or publish partial state. A failed recovery keeps admission closed.
Do not configure native and TypeScript Tasks writers in the same installation.

Exercise the full sequence in a packaged installation with a retained turn and queued
messages, including process loss before and after dispatch, reconnect, and rollback to
the retained release. Rollback must preserve committed queue receipts, event cursors and
execution identities against a compatible SQLite schema. Agent routines deliver through the selected Tasks owner.

## Execution journal

The coordinator opens the private v1 execution database through its existing
Task owner. For `executionHost: 1` the daemon verifies the retained API artifact and runs
the [Go execution host](decisions/0035-execution-host.md) with an in-process journal.
A private Node adapter receives claimed command IDs and emits provider events.
Older hosts can start a separate journal peer. A web restart cannot close provider
stdin. The Go coordinator initializes v1 and publishes durable launch descriptors.
The adapter stages file-backed inputs and writes
a private control file if the journal is busy. Replay restores the newest
staged control before allowing a newer direct write.

The host sends the first available output without a batching timer. A single
asynchronous receipt keeps provider I/O moving while the journal commits.
Group up to 64 consecutive text callbacks from one session if a previous
write is pending or the provider emits a synchronous burst. Seal the group
before claiming a command, settling it, or switching sessions or event kinds.
Journal pages contain at most 256 events and stop at
the first event reaching 256 KiB. A single larger event can therefore still
make progress. The Task owner checks execution, generation, session and raw
sequence before [projecting a compatible prefix](decisions/0030-project-retained-executions.md).
Text runs, questions, approval requests and selected scalar status events
commit without returning raw payloads for a second write. Provider-specific
events retain adapter ordering. On reattachment, validate the complete
journal sequence. Return only the callbacks needed for terminal evidence
and adapter state up to the saved cursor. A linked reply can leave a capture reference
for post-commit work and restart recovery. A command receipt becomes visible only after the
corresponding events. Lost acknowledgement never proves non-delivery.

The Go readers watch the database and WAL. A trailing writer barrier covers
the last commit. While that barrier is blocked, additional file changes
can signal progress at most once per 32 ms. The coordinator reads only
committed rows. It also registers for retained host exit
with a Linux pidfd and checks process identity. A failed watch or unsupported
process monitor stops the channel. Idle native execution delivery has no
periodic reconciliation. Launch uncertainty, staged writes and transient
errors can schedule retries. Older coordinator and host code can still use
their v1 reconciliation interval. During a [full application
update](TASK_RUNTIME.md#full-application-updates) a client may also poll
a pending submission receipt until its decision is available.

## Pinky

A separate lease protects `pinky/threads.sqlite`. New threads keep independent
attachments, events, reads and recovery. Earlier conversations retain their
original source. Only explicit legacy recovery can reconcile a missing
retained identity. Keep the original thread and request when delivering
an answer, reminder or worker result.

The thread owner and compatible foreground hosts open the existing Brain,
job and memory stores. The journal checks tool authority, step limits and
decision identity before execution. Worker claims and decisions survive
coordinator replacement. A jobs watch is installed before the first drain.
Each database owner arms its earliest reminder and wakes the coordinator
at the deadline. It rereads the committed view when a reminder changes.
Delivery reuses the original message identity and acknowledgment before
requesting a push. The coordinator still schedules enabled memory reviews.
New turns use the Brain tool interface. Older MCP clients finish with their
own retained release and keep their original request identities. Disablement cancels outstanding review work and preserves the
existing memory boundary.

### Worker results and rollback

The job owner commits a validated record in `job_results` and enters the existing
`report` delivery queue in one transaction. Input receipts settle first. A retry
looks up the same message and acknowledges its key without relaunching work.
Room-scoped reads use the job ID or that key. A result has its own execution,
outcome, validation issues, version and delivery state. Activity previews remain
bounded. Brain can select optional paragraphs and read a saved result without
authority to submit one or approve work.

Codex turn output and Claude structured output constrain the final response.
Text-only adapters submit the same envelope through the final event. A separate
submission tool would need its own authenticated job binding and finalization
receipt. The current event already binds execution identity and terminal status.
Only older retained runs without a contract marker can complete with plain text.

Raw provider responses stay in the private execution journal for diagnosis.
Only the coordinator can clear a settled worker's assistant text and result payload.
They expire 24 hours after recording the result. Cleanup runs at startup and hourly
in bounded batches, retaining event sequence numbers and command receipts.
This is logical deletion. Provider-managed history, backups and earlier jobs
without result records have separate lifetimes.

Before rollback, drain worker deliveries and back up the private databases with
SQLite's backup API. Restore the previous compatible application release and
leave the additive table in place. Older readers use the existing jobs and
chat projections. Reinstall the newer release to regain full result lookup and
resume expiry. Never reconstruct completed jobs from previews or reset a claim.

## Agent routines

The retained application starts the [Go scheduler](decisions/0028-go-routine-policy.md)
with its locked file description. The scheduler commits the next cadence,
run history and immutable Task request together. A ready coordinator delivers
the request with its isolated-worktree flag and stable Task creation ID and
returns the Task ID or dispatch error. Restart can retry an unacknowledged
request under the same identity. A manual run preserves cadence. Stop the
resulting Task from its Task controls.

Script scheduling continues without the web process. The scheduler arms
deadlines, watches retained host records and sends revision, active count and
agent readiness over `scheduler.sock`. The Rust application handles preparation,
launch, inspection, stop and acknowledgement. Restored invocations are
inspected by their original run ID. The Go owner records completion before
authorizing cleanup. A failed acknowledgement retries on a later wake.

At startup missed schedules are recorded as skipped. Already admitted
requests resume under their original identities. Earlier releases ignore the
nullable dispatch column. An unacknowledged admission keeps its pending note
and resumes with its original identity when a compatible agent owner returns.
Restore the matching application and scheduler together.

Keep adapters required for retained releases and rollback until compatibility
evidence permits their removal. Keep architecture checks effective by correcting
dependencies or documenting a narrowly reviewed boundary.

## Installed Node runtime

The installed coordinator, provider SDK adapters, npm launcher and delegated CLI commands
still need Node. A standalone `cli: 1` release uses Go for version, help, compatibility and
supported local controls. Keep Node for installation effects and retained entrypoints.
Before removing it, verify a clean install, login, Task and provider execution, upgrades,
interrupted recovery and rollback with Node unavailable, including retained hosts.
The [terminal host](decisions/0032-retain-native-terminals.md) runs in Rust
on capable daemon releases. Older releases and systemd launchers still
need the original Node host, PTY binding and screen serializer. Keep the runtime in the integrity manifest and retain the
release that started each live host. Web development tools and provider
executables installed outside Palmagent have independent requirements.

Before retiring an adapter, check its replacement against the same boundary.

| Adapter | Evidence for replacement |
| --- | --- |
| Provider SDKs, ACP bridges and external tools | Compare fresh, temporary and resumed sessions, streamed text, tool results, usage, cancellations, answers and approvals across an update. Check each supported agent. |
| Login and account management | Reuse existing passkeys, counters and account bindings. Check origin enforcement, enrollment, expiry and revocation on open streams. |
| Compatibility terminal host and screen serializer | Restore input, output, resize, scrollback and reconnect state with a running process and an older saved screen. |
| CLI, launcher and installation | Exercise install, staged update, failure recovery and rollback with retained executions. Check command compatibility and verify the actual processes and signed package contents. |

Compare total installed bytes including shared runtimes and retained releases.
Measure compiler time, edit to readiness, CI wall time and running memory
separately. Removing an executable from a manifest alone cannot establish
any of these savings.

## Standalone updates

On packages with `installationPolicy: 1`, the [Go driver](decisions/0036-installation-policy.md)
sequences fresh installation and drives standalone activation and recovery. Rust selects
and verifies the signed release and prepares its files. Earlier `standaloneUpdate: 1`
packages retain their Rust driver. The CLI holds the installation lock and serves host operations to the
worker, including plugin management, provisioning, gateway lifetime and receipt writes.
The daemon retains the update host independently of the web process. Interrupted handoffs
keep the pinned release pair and request identity in the existing activation receipt.
A storage-incompatible target requires explicit recovery if activation fails.

A fresh release retains its signed-manifest-verified compressed archive alongside the
bundle. On retry the worker authenticates the archive again, compares files and modes
and rejects extra entries before running any candidate code. An older retained release
gains the archive after comparison with a fresh download. The cache belongs to the
release directory and follows the same retention lifecycle. Stage timings are emitted
in the update host log in milliseconds. Source, npm and previous releases retain their
existing paths. The first update from a previous package runs that package’s updater.
