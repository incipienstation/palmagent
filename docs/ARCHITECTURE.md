# Backend architecture

Palmagent organizes backend code by feature and uses ports and adapters at external
technology boundaries. Feature modules are code ownership boundaries, not separate
packages or deployment units. Their internal structure follows the same rules.

The [installed ownership inventory](RUST-MIGRATION.md#current-ownership) and
[runtime contracts](decisions/0026-runtime-boundaries.md) apply across languages.
A TypeScript feature can expose an HTTP adapter while the Go owner makes the
admission decision and commits its result.

## Layout and ownership

```text
apps/server/src/
  modules/
    tasks/          # Task state, message queues, session ownership, history, attachments
    pinky/          # Assistant decisions, tool receipts and deferred work
    spaces/         # Space registration, discovery, validation and preferences
    routines/       # Scheduling policy and routine execution history
    terminals/      # Terminal admission, recovery and worktree retention
    auth/           # Authentication, enrollment and login sessions
    agents/         # Provider execution, recovery, models, skills, limits and voice
    telemetry/      # Optional performance sharing, preferences and bounded metric export
    installation/   # Installation, updates, compatibility and host settings
  platform/         # Reusable external technology support
  kernel/           # Small, technology-neutral contracts shared by features
  composition/      # Runtime assembly, implementation selection and resource ownership
  bootstrap/        # Executable entrypoints
```

A feature uses the following structure as needed:

```text
modules/<feature>/
  api.ts
  domain/
  application/
    ports/
      inbound/
      outbound/
    use-cases/
  adapters/
    inbound/
    outbound/
```

Do not create empty directories, one class per operation, or generic DDD base classes
to fill this template. A small use case can be an ordinary TypeScript function. Add
more files when the behavior warrants them. Messages and native session ownership
remain part of Tasks until there is evidence for a separate ownership boundary.

## Contracts and dependency direction

Inbound ports describe what the application provides. Inbound adapters translate
HTTP, CLI, local socket or scheduler input into calls to those ports. Use cases
implement the inbound contracts.

Outbound ports describe capabilities the application needs. Outbound adapters
implement those contracts using SQLite, files, provider processes or external APIs.
Both kinds of port belong to the application; neither imports an adapter class.

The source dependency direction is `adapters -> application -> domain`. Application
code uses outbound contracts rather than importing their implementations. Domain
code expresses state and product policy without performing I/O. Supply the facts
needed for a decision, including the current time when relevant, as values.
Deterministic utilities do not automatically belong to the domain: decoding a
provider's CLI output is adapter work even if the decoder performs no I/O.

Feature consumers use public contracts exported by `api.ts`, not another feature's
service, repository or adapter implementation. `api.ts` re-exports selected inbound
contracts and neutral types; it does not duplicate them or export every internal
file. Keep module dependencies acyclic. Compatible public APIs can be connected
directly; do not introduce a bus or adapter for every internal call.

`packages/shared` continues to own cross-tier models and wire contracts. Reuse
neutral models where appropriate without copying identical types. HTTP request
objects, cookies, SSE framing and database handles do not belong in core contracts.

## Common technology and composition

`platform` holds common HTTP parsing, database connections, migrations, private file
operations, process transport and IPC machinery. Feature-specific SQL and provider
behavior belong to their feature's outbound adapters. Sharing a SQLite connection
does not grant a feature unrestricted access to another feature's repository.

Composition selects implementations, connects features and owns resource lifetime.
Each executable assembles only the resources it needs. Server, CLI, execution hosts
and terminal hosts keep their distinct operational lifecycles. An optional
`modules/<feature>/composition.ts` may assemble that feature as a helper; it does
not start a second independent composition root. Core code and adapters never
import composition or retrieve services from a global container.

Bootstrap handles process arguments and signals and invokes runtime assembly.
Importing application modules must not start listeners, timers or subprocesses.
Construction, startup and shutdown are explicit. Keep packaged executable names
stable when changing source paths.

## Persistence and verification

Repository separation must preserve shared connection and transaction semantics.
Task, message, attachment and event changes that are atomic today remain atomic.
Recovery and PR association policy are explicit application/domain behavior;
persistence adapters preserve the resulting records and read projections.

Test core behavior with memory repositories and fake execution ports. Test concrete
adapters against their port contracts, including failures, ordering and atomicity.
Retain integration coverage for runtime assembly, HTTP, process ownership and
restart recovery. Keep tests under `tests/modules`, `tests/contracts`,
`tests/integration`, `tests/architecture` and `tests/support` as appropriate.

Architecture checks must cover layer dependencies, access to module internals and
cycles. Check type imports and re-exports as well as runtime imports. Unknown source
locations must not silently escape classification. Folder placement alone is not
evidence that a boundary is respected.

## Task execution and recovery

On daemon installations the API delegates durable transitions and recovery to the
[Go Tasks worker](RUST-MIGRATION.md#tasks-ownership). In the local TypeScript path,
`MessagePolicy` owns queue and delivery decisions. `TaskExecution` owns execution admission,
reserved capacity, active handles, replay baselines, and terminal evidence. `TaskService` applies
persisted task effects and coordinates queue advancement after execution ownership is released.
A discarded reservation releases only its capacity; late callbacks cannot affect a newer turn
for the same task. View shutdown leaves retained executions and their durable receipts intact.

`recoverTaskExecutions` reattaches known executions before resetting orphaned tasks, then
reconciles message queues using the same retained-task set. Shared sessions keep their separate
connection recovery. Independent execution identity or connectivity uncertainty stops recovery
rather than resetting a task or resending a message. Recovery timestamps and queue scheduling use
the clock supplied by composition.

The daemon's historical `web` host now retains the API and Task owner. `server.js` holds a
process-lifetime lock before opening the database, owns local control, and launches a dedicated PWA file server.
The Go owner binds the public HTTP listener and update handoff socket.
[Selected reads](decisions/0027-go-snapshot-reads.md) authorize and read the same
snapshot. The [Go gateway](decisions/0034-go-application-services.md) authorizes terminal
upgrades and relays frames to the retained host. Other feature requests go over `routes.sock`.
The private `api.sock` listener remains separate. A [single private connection](decisions/0031-share-task-metadata.md)
carries Task metadata changes and account observer demand. Go registers
each browser before reading the canonical inbox or selected Task snapshot. It subscribes to committed history and rereads the head before
sending the first frame. Static requests reach
the private view socket. A view restart cannot instantiate another TaskService
or stop admission. The child exits when its IPC lease ends.

During compatible full updates a temporary gateway can accept authenticated, idempotent Task
submissions into a separate SQLite inbox while the owner and view restart. The gateway has
read-only access to login sessions. Only the locked Task owner drains commands through existing
Task use cases and commits delivery decisions. Optional direct Rust read routes keep their read-only
boundary. See [Task owner and web view](TASK_RUNTIME.md) for lifecycle,
compatibility, verification and limits, and the [boundary experiment](performance/task-runtime/README.md)
for the original measurements.

## Design references

- [Ports and Adapters, Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture)
- [Component + Strategy, Alistair Cockburn](https://alistaircockburn.com/Component%20plus%20strategy.pdf)
- [AWS project structure guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/hexagonal-architectures/best-practices.html)
- [Domain-Driven Hexagon: folder structure](https://github.com/Sairyss/domain-driven-hexagon#folder-and-file-structure)
- [Composition Root, Mark Seemann](https://blog.ploeh.dk/2011/07/28/CompositionRoot/)

## Native application modules

The installed Go binary lives under `apps/task-watch/cmd/palmagent-api`.
Its private packages separate the Task writer and gateway (`owner`), execution
journal and process monitor (`execution`), Brain and job stores (`pinky`) and
routine policy and persistence (`schedule`). Login (`login`), static files (`view`),
packaged commands (`cli`) and installation policy (`installation`) use separate packages.
Shared change notifications and
command framing live in `change` and `wire`. The separate diagnostic command
at the module root uses the gRPC event contract.

The API coordinator passes its lock to the project owner. A second owner uses
a separate lock for Pinky threads. The project owner connects to the execution
journal before recovery. The retained Go execution host opens its own journal in process.
Older hosts can still use a separate journal peer. Never couple provider lifetime to a web connection.

`apps/palmagent-runtime` supervises the [retained Go scheduler](decisions/0028-go-routine-policy.md)
through `platform/scheduler.rs`. The child verifies the shared application lease
and owns routine mutations. Rust `composition.rs` serializes command handoff
and dispatches the admitted host jobs. The routines module provides the HTTP
adapter, command and job contracts, worktree operations and retained-host
adapters. `main.rs` owns startup and shutdown. Shared filesystem and process
transport live in `platform.rs`. The daemon and application share
`packages/native-telemetry`. The application records scheduler write timings
against the consent epoch in which it issued the command.

Retained script invocations use the same binary in `routine-host` mode. The
`application/retained.rs` use case owns one-shot admission and completion persistence policy;
its file adapter preserves the existing claim, stop, and result protocol. The platform process
adapter runs a native watchdog with a pipe lease and a separate process group. The host stays
independent of the scheduling process, and the daemon guardian retains cgroup cleanup ownership.
The retained release's `routineHost: 1` capability selects this host; releases without it keep
their Node host. The Node entrypoint remains packaged for older daemon compatibility.

`pnpm architecture:check` also runs the Rust syntax-tree boundary check, including imports,
qualified paths, unknown source placement and cycles. Real-process server contracts check
native wire projections against the TypeScript contracts. The
[calendar vectors](../apps/task-watch/internal/schedule/calendar_test.go) exercise the Go
scheduler. The Go owner bootstraps the product schema under the lease. Feature
repositories repair historical projections before the API opens. The local
compatibility path reads the same [schema files](../apps/task-watch/internal/schema).

The [shared HTTP contract](../packages/shared/src/http-routes.ts) supplies
browser request and response types. The server typecheck compares its mounted
routes with the serialized contract in both directions. Run
`node scripts/gateway-contract.mjs` after changing a direct read path or the
initial Task frame. The architecture check rejects stale Go bindings.
Keep validation and provider-specific values inside adapters.

### Rust feature boundaries

The native boundary checker classifies every source file, including `mod.rs`, by feature
and layer. New features use `modules/<feature>/{domain,application,adapters}` with Rust's
normal file or directory modules. A feature's optional `api.rs` only re-exports neutral
domain types and application contracts. Other features enter through that API; domain
code and platform utilities do not depend on another feature. Source and feature graphs
must both remain acyclic. Assembly `mod.rs` files only declare modules; executable wiring
belongs to composition. Application errors express outcomes; inbound adapters map those
outcomes to HTTP status codes.

The syntax-tree checks cover imports, re-exports, aliases at their import sites, qualified
paths, inline module scopes, and explicit paths in macro input. Alternate `#[path]` modules
and `include!` are rejected in production source. Direct Cargo dependencies (including
renamed crates) are checked against a small core allowlist, so new dependencies require
review before core code can use them. These checks are not Rust name resolution or macro
expansion: review generated code, macro implementations and newly introduced technology
dependencies explicitly. Existing native routine JSON projections remain a
compatibility boundary, not permission to introduce HTTP or database handles into core APIs.

Follow the [native migration gates](RUST-MIGRATION.md) for each ownership transfer.

### Read ownership

The [Go gateway](RUST-MIGRATION.md#read-routing) serves authenticated
project Task lists and details, projected transcript pages and changes,
operation summaries, activity details, usage and Routine reads. It checks
session validity and scope in the snapshot that supplies the response.
A canonical Task or history lookup can return a missing-Task response
when that snapshot has no matching row. A row owned by another origin
and either form of Pinky thread ID still go to the feature listener.
A Task view includes only public queue fields. Event rows, projection
updates and the raw cursor commit together on the Task writer.

For eligible direct reads, the Go writer refreshes session activity at most
once per minute. Recheck the session in the serving snapshot. The feature
listener handles ambiguous cookies, contended refreshes, projection repair, expanded
operation details, file content and requests outside the direct contract.
Its adapters use the private Go reader and the shared display serializer.
Source and legacy installations can select the local TypeScript readers.

Both Go and Rust readers enforce page limits, continuation keys, revision
order, and the distinction between missing and unavailable data. Activity
reads preserve the full inclusive range and opaque provider payloads.
The gateway binds reusable SQLite statements to each read transaction.
It validates each projected item before copying the stored JSON into a
page. Only a SQL null produces a deletion in a change page. No transcript
or session data is reused across requests.
The Go gateway and its private reader share one encoded usage response
per database. Every public request checks the session in the same snapshot
as the committed usage revision. A changed revision causes one ordered scan
of result events through a partial index. Concurrent usage requests wait
before taking a reader connection. Other routes can still read during a refresh.
Operation summaries omit internal members. The optional Rust Tasks module
uses bounded blocking workers, a read-only snapshot and a revision cache
for usage. The default gateway has no dependency on that listener.

The opt-in direct-read experiment adds a Rust auth read use case with a read-only session adapter.
Its public HTTP middleware checks the same expiry and revocation state as the Go gateway and coordinator.
The Tasks public adapter validates existing request contracts, checks task existence through a
read port, and uses the existing native readers without a Node callback. Composition owns the
separate loopback listener and its private configuration endpoint. The public listener never
mounts private application control routes. A strict projection repository rejects dirty snapshots;
Node repairs retained dirtiness before enabling it. The Tasks worker commits subsequent event
batches and projection changes in one transaction. The ingress sends unselected routes to the Go gateway. See [direct-read experiment](performance/direct-task-reads/README.md).

## Pinky Brain

The [Pinky thread owner](RUST-MIGRATION.md#pinky) enforces durable choices and
owns the worker queue, memory and conversation receipts on daemon installations.
The [Pinky decision contract](decisions/0011-pinky-brain.md) runs in the
execution host for every Pinky chat turn. The server drains accepted jobs, reattaches by
execution ID across compatible updates, and delivers results to the originating room.
Implement `Brain.think(context, signal)` and supply it through
`brainFor`. The context, worker queue, scheduler, messenger, tools and journal each
have their own ports. A worker provider can be selected independently of a Brain.

Run the offline contract tests from the repository root.

```sh
pnpm --filter @palmagent/server exec node --import tsx --test tests/modules/pinky/agent.test.ts
```

For a live inference preview, pass the installed CLI names in turn order. Each
nonempty input line is one message. Selection cycles through the supplied CLIs.
Each receives up to twelve prior visible messages, so use sample text appropriate
for every selected account. Each CLI uses its own authentication and usage limits.
The preview prints proposals, simulates delivery and removes its temporary journal
on normal exit. It never starts workers or posts to the live conversation.

```sh
printf '%s\n' 'Call the sample project Garden.' 'What is its name?' |
  pnpm --filter @palmagent/server exec tsx scripts/pinky-brain.ts codex claude
```
