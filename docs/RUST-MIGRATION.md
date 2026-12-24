# Native backend migration

Go owns the installed HTTP listener, Task transactions, live rendering and routine clock. Rust owns process supervision and the independent routine host. Each change moves a working
behavior through the same feature, application, domain and adapter boundaries used by the
TypeScript backend. The PWA and cross-tier contracts remain TypeScript. Language choice
alone does not establish a performance improvement.

## Current ownership

| Behavior | Authoritative owner | Boundary that remains |
| --- | --- | --- |
| Host supervision, retained processes and activation | Rust daemon | Existing installation and update protocols |
| Cron validation, local calendar, due selection and notifications | Independent Go scheduler | The retained application starts a verified scheduler even when the web host is unavailable |
| Agent and script routine definitions, admission and history on daemon installations | Rust application runtime | The ready API coordinator delivers agent runs through Tasks and serves the committed read projection |
| Retained script execution and completion | Rust routine host | Older releases may still use the packaged Node host |
| Task usage aggregation on daemon-backed installations | Go Task read use case | TypeScript authentication and HTTP response |
| Historical Task activity-detail expansion on daemon-backed installations | Go Task activity read use case | TypeScript authentication, task/range validation and public response; legacy/source setups keep their local reader |
| Transcript pages and incremental changes on daemon-backed installations | Go Task transcript read use case | TypeScript schema bootstrap, repair, authentication and public response |
| Transcript activity operation lists on daemon-backed installations | Go Task transcript read use case | TypeScript authentication, shared display contract and public response |
| Task message transitions, retained dispatch and restart recovery on daemon installations | Go Tasks worker under the API coordinator lease | TypeScript routes, provider adapters, source and legacy configurations |
| Task creation, control actions, provider events and projection writes on daemon installations | Go Tasks worker | Provider handles and schema bootstrap in the API |
| Legacy history, execution records and expanded conversation content on daemon installations | Go Tasks SQLite reader | Shared display serialization, UTF-16 content boundaries and public response |
| Space catalog writes and discovery matches, attachment index and push subscriptions on daemon installations | Go worker | Space registration and removal preflight, catalog listing and path validation, file operations and network delivery in their existing adapters |
| Installed session checks, credentials and GitHub binding storage | Go worker | Public authentication routes and provider libraries in TypeScript |
| Standalone release selection, file preparation and activation on capable installations | Rust update worker | CLI admission and host lock, shared wire schemas, plugin managers, daemon operations and update gateway |
| Remaining Space, WebAuthn and OAuth ceremonies, terminal and installation use cases | TypeScript backend | Feature-specific ports and adapters |

The coordinator starts the [Go gateway and owner](decisions/0021-go-task-gateway.md) from
the release manifest. The existing Rust loopback experiment has a separate
capability handshake. Source development retains the in-process implementation
unless explicitly configured with [the Go binary](performance/task-stream.md#optional-go-api).

Mediated reads use read-only SQLite snapshots on the private Go socket.
The gateway validates the shared schemas. An unavailable or incompatible
projection fails closed. Activity expansion preserves the full inclusive
tool range, including large outputs. Transcript pages use the existing
30-item and 256 KiB budgets, revision and key continuation, tombstones,
and 50-step activity pages. TypeScript still bootstraps the schema, repairs
historical dirty projections and runs the fallback renderer in local configurations. Routine host availability
and direct loopback routing are independent of this read selection.

## Direct public read experiment

An opt-in same-origin ingress split sends the five migrated GET routes directly to a separate
Rust loopback listener. Rust owns cookie-session verification, public validation, task existence
checks and final response encoding for those requests. Go forwards feature routes to Node, which
owns authentication ceremonies and schema migrations. Production event
batches already publish events and projection updates atomically; startup repairs retained dirty
projections before enabling the direct listener. Direct reads reject dirty projections and never
call back to Node. Reader algorithms and admission limits are retained for controlled comparisons.

This listener advertises `taskReadHttp: 1` on the private runtime health boundary and is configured
through the private `/v1/task-reads/http` endpoint. `NATIVE_READ_HTTP_PORT` is disabled by default;
ingress routing is a separate explicit step. See the [experiment and rollback instructions](performance/direct-task-reads/README.md).
This adds a session-validation reader, not a second session or Task writer. An API-owner crash
can leave direct committed reads available; ordinary owner shutdown disables the listener.

The listener also provides routine definition creation, updates and deletion on startup.
The API checks the `routineWriteHttp: 1` capability. Ingress selects by method
and path. The public adapter sends the validated command directly to the existing Rust routine
owner. The scheduler pushes revision changes through its private socket. Manual run/stop and agent Task
delivery continue through Node. Reverting ingress selects the mediated path against the same owner.

## Gates for every slice

1. **Name the behavior and authority.** Identify the existing use case, observable contract,
   persisted records, transaction boundary and single writer. State exactly what remains
   in TypeScript. Do not run competing schedulers or writers during a transition.
2. **Keep the core portable.** Put policy and state transitions in domain code; put use cases
   and inbound/outbound contracts in application code. Inject time, identity, persistence,
   process execution and external APIs through ports. Keep HTTP, SQLite, filesystem and
   provider mechanics in adapters, with explicit startup and shutdown in composition.
3. **Preserve the boundary contract.** Reuse `packages/shared` wire definitions as the source
   of truth; verify native projections against representative existing contract vectors.
   Preserve invalid-input behavior, ordering, cancellation and ambiguous-delivery semantics.
   Extend existing tests where they already exercise the boundary.
4. **Transfer ownership with recovery.** Preserve atomic updates, durable admission and
   execution identity. Exercise interrupted startup, owner restart and pending completion
   where relevant. Rollback must select one compatible owner without replaying accepted
   work; incompatible retained state must fail closed. Product database migrations remain
   in the current bootstrap until their ownership is explicitly transferred.
5. **Pass the harness.** Required CI checks backend architecture. Verify parity and recovery in CI, and
   exercise cases requiring a specific host or existing installation locally. Native CI includes format,
   Clippy and workspace tests; real-process contracts cover the native/TypeScript boundary.
   Architecture fixtures must demonstrate rejection of any newly supported bypass mechanism.
6. **Record the result.** Update this inventory when ownership changes. Distinguish local
   evidence, current-head CI, merge, publication and installed behavior. Compare performance
   only under matched workloads and settings using the existing telemetry dimensions.

## Tasks ownership

The installed Go worker owns durable task state, message queue progression, retained
execution coordination, recovery, event batches and conversation projection writes. The public HTTP, SSE and local session contracts continue to use
the shared TypeScript definitions. The API and CLI can adapt those requests to the new
owner. Provider invocation, Space and worktree management, attachment files, and push
delivery are ports called by Tasks.

On daemon-backed installations the API coordinator passes its locked file description to
a release-matched Go worker. The worker validates the lock inode before opening the
product database. Startup prepares the complete attachment list. The execution adapter
installs those handles synchronously, then Go commits recovery before callbacks run.
Source and legacy configurations use their local implementation.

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

The API owns provider and filesystem calls, maintenance preflight, in-memory UI state,
push delivery and provider integrations. Go renders the live transcript on the write connection. It passes external observations to the worker
and publishes committed state. Existing source and legacy deployments keep their local
adapters. Opening or upgrading a database still runs the schema bootstrap and repairs
historical dirty projections before the worker takes over.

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

## Agent routines

On daemon installations the application runtime stores agent definitions and admits manual and
scheduled runs. Admission commits the next cadence, history row and immutable Task request in
one SQLite transaction. The request carries an isolated-worktree flag and a stable Task creation
ID. The API delivers it through ordinary Task admission and returns the Task ID or dispatch
error to the routine owner. Restarting the API can retry an unacknowledged request with the same
identity. A manual run preserves cadence. Users stop the resulting Task from its Task controls.

Script scheduling continues without the web process. The Go scheduler arms the next deadline
from committed definitions and watches retained host records for completion.
It sends agent readiness and revision changes to the Tasks coordinator over
`scheduler.sock`. On the first connection after either owner starts, the application
records missed agent schedules as skipped
and resumes delivery of already admitted requests. Routine lists and history use the shared
committed read projection. Source installations retain their local scheduler.

The additive nullable dispatch column is ignored by earlier releases. After rollback they can
read the original cadence and history and schedule future runs. An unacknowledged admission
keeps its pending note and resumes with its original identity if the native agent owner returns.

Keep the Node implementation that is required for older retained releases or rollback until
compatibility evidence permits its removal. Do not widen an exception in the architecture
checker to make a migration pass; change the dependency direction or document a narrowly
reviewed boundary instead.

## Standalone updates

An installed package advertising `standaloneUpdate: 1` uses its release-matched runtime
to select the signed release, prepare its files and drive the update through activation
and recovery. The CLI holds the installation lock and serves host operations to the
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
