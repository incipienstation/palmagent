# Session lifecycle and independent application updates

Status: implemented for package installations. Deployment is separate from source
merge. The first migration from a legacy runner still requires an idle window;
source installations retain the legacy lifecycle.

## Ownership

A provider session is conversation history; an execution is one live invocation.
Preserving history or resuming a session does not prove an execution survived.
Every Palmagent-started invocation now has an execution host that owns its adapter,
child process, input channel, and normalized event journal until it finishes.
Application updates do not restart these hosts. Existing invocations keep their
original release; new invocations use the activated release.

For ordinary Claude and Codex tasks, the packaged execution host starts a per-run
Agent Client Protocol (ACP) bridge with the installed provider CLI, the task's
working directory and its selected account. Approvals, questions, streamed output
and delivery receipts flow through the execution journal. The [user guide](USER-GUIDE.md#agents-and-usage)
lists native transport exceptions and explains how source runs select an adapter.
The native Claude path uses the Agent SDK. Older runner-socket installations retain
their stream protocol until the idle upgrade moves them to execution hosts.

External sessions remain in their native process. Dispatch explicitly connects an
eligible Codex session to that process; browser reconnects and application updates
restore the connection without starting a replacement process. Sessions without a
shared transport retain saved-message preview.

```mermaid
flowchart LR
  Browser[Browser / PWA] --> Web[Go gateway and Task owner]
  Web --> App[TypeScript feature handlers and SDK adapters]
  App --> View[Replaceable static view]
  Web --> Product[Product database and event projection]
  Web --> Registry[Execution registry and journals]
  Registry <--> A[Execution host and journal peer / release R1]
  Registry <--> B[Execution host and journal peer / release R2]
  A --> Claude[Original Claude process / input channel]
  B --> Codex[Original Codex process / input channel]
  Updater[Update executor] --> Web
```

Execution admission and durable control use a shared SQLite registry. The
[native supervisor](DAEMON.md) controls process lifetimes separately. The
coordinator and finishing hosts submit admission requests to the
[Go journal](RUST-MIGRATION.md#execution-journal). Each invocation has its own
sequence in the shared registry. A retained host verifies its release's Go
artifact before opening the journal. Existing hosts can keep working during
a compatible supervisor or API replacement.

## Process and artifact boundaries

New packages use the [Rust daemon](DAEMON.md) and its delegated host groups.
The following service layout remains supported for existing installations until
an idle `setup` migration.

`palmagent.service` serves HTTP and the PWA. Each invocation runs under its own
`palmagent-execution@<uuid>.service`, with no `PartOf`, `BindsTo`, or restart
relationship to the web service. Systemd owns its cgroup with `KillMode=control-group`
and `Restart=no`. A failed execution host is never automatically respawned into
a second provider invocation. Aggregate execution resource limits live in
`palmagent-executions.slice`.

The installation owner can invoke a bounded root-owned helper that accepts only
one execution UUID and starts its corresponding unprivileged service. It cannot
supply arbitrary commands, unit properties, or another unit name. Provider adapters
and CLIs run as the installation owner, not root.

The small launcher reads a private descriptor and verifies the invocation ID,
protocol, owner, release root, and runtime root. Every invocation pins the retained
Palmagent package tree and a content-addressed Node executable. The host makes an
exclusive durable claim before starting the provider, so a repeated start request
cannot duplicate a run. Provider CLI installations remain externally managed;
Palmagent updates do not change them. Operator changes to those CLI installations
are outside this update guarantee.

The first package activation snapshots its complete installed package. Later
updates retain a verified standalone bundle or Stable npm prefix under the installation's
releases directory; see [distribution and migration](STANDALONE.md#updates). They
never overwrite a tree referenced by an execution. The global CLI forwards to
the active retained release. Completed journals, releases, and runtimes are
currently retained; no automatic garbage collection is implemented. Operators
must account for their disk usage and must not remove referenced artifacts.

## Durable control and recovery

The execution database uses WAL, full synchronous writes, a busy timeout, and a
versioned schema. It contains admission reservations, execution identities,
normalized events with monotonic per-execution sequence numbers, pending provider
questions, typed command receipts, and persisted legacy stop/steer intent.
Shared wire schemas live in `packages/shared`.

Admission enforces a global concurrency limit and exclusive task/provider-owner
reservations. A host claims its reservation with its PID, boot identity, and
process start identity. Queued cancellation and admission serialize through the
same database. Uncertain starts retain their reservation for reconciliation.
Closing the web client never settles a run or closes the provider's stdin.

Commands support send, steer, answer, approval, interrupt, and cancel. A repeated
command ID with the same content returns its existing receipt; different content
is rejected. Answers must match the persisted request ID. A claimed command with
an uncertain delivery result is not automatically resent: a provider write and a
SQLite receipt cannot be committed atomically. The product message queue already
holds uncertain delivery for review.

Claude and Codex input requests appear as **Needs input**. Sending an answer
keeps the question visible until the execution host confirms the provider write.
A rejected answer retains the question and permits an explicit retry; an uncertain
delivery cannot be resent automatically or through a duplicate submission.
The delivered answer is recorded with its receipt so a replacement web process
can clear the matching question without reviving a stopped turn or clearing a
newer question. Codex request-resolution notifications also clear expired questions.

A replacement web process attaches to the existing journal, including invocations
that completed while it was absent. Replay rebuilds terminal bookkeeping while
the product cursor prevents duplicate events and repeated questions. Provider
session mismatches are rejected inside the execution host, including when no web
client is connected. A confirmed lost host produces an abnormal exit; it does not
create a replacement invocation. Store or identity access errors retain ownership.

The Go journal watches the database and WAL before the first read. A
file event can arrive before commit. The reader crosses the SQLite writer
lock, then checks the committed rows. A retained host drains only commands
addressed to its invocation. The coordinator also watches each host's process
descriptor and verifies its boot and start identity. Idle native delivery
has no repair interval. A lost watch closes the affected channel.

Source and legacy execution adapters retain their one-second reconciliation
interval and per-invocation command hints. In both paths an empty command
or admission queue needs only a read. An exclusive claim rechecks the queue
inside its transaction. Release checks are [independent](USER-GUIDE.md#updates).

For a retained approval the provider receipt and decision are committed
together. A rejected decision can be retried. Uncertain delivery retains
the original identity. Replaying an older receipt must leave a newer
permission request or question open.

Host persistence runs in order with short SQLite waits and asynchronous backoff
for `SQLITE_BUSY`. Each operation retries for up to 60 seconds, allowing provider
pipes to drain while another process holds the write lock. Final output commits
before the execution is marked finished. Only database operations are retried.
Provider commands are never resent because receipt persistence was delayed.
Permanent errors or an exhausted retry window stop the host with an explicit
storage failure, leaving uncertain delivery for reconciliation.

### General file inputs and upgrades

For a ZIP, PDF or other general file, the API checks the Task attachment index
and pins the file in a private `<execution-id>.files/` directory before taking
the execution database writer. A hard link keeps the bytes available through
Task retention. Across filesystems the API saves a private binary copy. The
execution row keeps its compact descriptor. The general file entry in
`launch_inputs` contains a versioned digest, size, media type and filename.
After claiming the execution, the worker verifies the file and prepares a
separate working copy for provider tools. A failed check stops delivery.

The execution database stays on protocol v1. No offline conversion is needed.
New hosts create `file_input_hosts` if absent and register support when they
claim work. Only those hosts receive file references in new send and steer
commands. Older hosts continue to receive inline inputs. Existing v1 jobs,
commands and receipts remain readable without a startup rewrite. This upgrade
does not reclaim historical database space. Image, video and update inbox
payloads retain their existing formats.

Back up and restore the whole execution directory, including file inputs and
the pinned releases needed to run queued work. Allow active work to finish
before reverting to a release without file reference support. Completion,
cancellation before launch and confirmed loss release execution files after
the database commit. On startup the API retries cleanup for terminal entries
and removes unregistered file inputs older than one day.

### Execution controls and diagnostics

The API skips unchanged control writes at turn completion. If the database writer
is busy, the API owner atomically stages the latest stop and steering state in a
private `.control` file in the execution directory. Reconciliation and shutdown
retry the SQLite write. A replacement API reads the staged state first. Keep this
directory with the database during recovery. Before reverting to an older API,
allow pending writes to drain because earlier clients only read SQLite.

Execution service journals include `execution_store_busy` and
`execution_store_recovered` records. Once a minute and at shutdown,
`execution_store_metrics` summarizes completed operation counts, busy retries,
maximum database-attempt duration (`maxAttemptMs`), and maximum local persistence
queue wait (`maxQueueMs`). Attempt duration includes SQLite lock waiting and SQL
work; it is not a measurement of lock-holder duration. These records contain
operation names and timings, without prompts or command content. Existing hosts
retain their original release and gain these changes only in a new invocation.

## Update activation

1. Resolve and retain one exact compatible version under the existing update lock.
2. Install it into a new prefix and verify package identity, CLI identity, required
   runtime files, and the execution, storage, and application API contracts.
3. Enter the existing short admission barrier and require the live web server to
   acknowledge both maintenance and independent execution support. Existing runs
   and provider input channels remain active. For compatible Linux daemon release pairs, the
   [update gateway](TASK_RUNTIME.md#full-application-updates) can persist new Task and message
   submissions for processing after maintenance.
4. Record previous and target configuration atomically. For daemon installations,
   replace the control daemon and web process through private IPC; legacy installs
   update application units. Native daemon routine hosts retain their processes;
   source and legacy web-owned scripts must finish before activation. See
   [routine update boundaries](DAEMON.md#updates-and-migration).
5. Verify the exact running version and health. Update the one-shot executor's
   release reference and record success. The PWA prepares its service worker,
   checkpoints per-tab state, and switches at a quiet moment automatically.

There is no distributed atomic transaction across npm, systemd, SQLite, browser
storage, or plugin managers. The user sees one automatic update flow; running
invocations retain their own immutable references throughout. A browser stream
may briefly disconnect. Drafts, attachments, forms, and scroll position use the
existing per-tab checkpoint; in-flight submissions and composition delay refresh.

Candidates currently require execution protocol, product storage, and application
API version 1. Future releases must maintain these compatibility contracts or add
an explicit migration path before advancing them. An incompatible candidate is
rejected before activation. The execution database is not migrated by web startup.

After a failed switch, the updater attempts to restore the previous application units and configuration
and check their health only when the Task storage generations match. The activation receipt distinguishes
`restored` from `recovery-required`; the failed update pauses unattended retries.
Both releases remain available. This is application restoration, not a database
rollback. A killed updater may require receipt-guided manual recovery; it must not
silently erase the hold or restart execution units.

## Legacy migration

A live CLI owned by the old runner cannot safely be moved into an independent
host with its original input channel. The old installation must finish its work
naturally. Its idle check and maintenance barrier stay in place for the first
package upgrade. Activation then installs independent execution units, retains
the new package/runtime, and configures the web server to use them. Subsequent
compatible updates no longer wait for active, queued, or waiting independent runs.

The obsolete runner is not an execution authority after migration. Source setups
still use the runner or explicitly selected in-process development backend and
retain their idle update guard. A configured but unreachable daemon now fails
startup rather than silently moving provider ownership into the web process.

## Verification

Hermetic execution tests launch real child processes using fixture Claude and
Codex protocols, with isolated homes, repositories, and state. They assert the
same provider PID/session and release across client replacement, output persistence
without a view, question delivery through the original stdin, duplicate command
rejection, and admission ownership. HTTP lifecycle tests restart the complete web
server and verify pending input and exactly-once product projection after offline
completion. Updater tests keep running/waiting tasks and active execution records
while verifying that only the web service is restarted and old artifacts survive.
These fixtures do not invoke authenticated provider services.

After `pnpm pkg:build`, explicitly run the packed systemd acceptance test on a
Linux test host with non-interactive sudo:

```bash
pnpm exec tsx apps/server/scripts/execution-systemd-smoke.ts
```

It creates uniquely named temporary units and isolated fixture state, replaces
the web service with a second retained package tree, and verifies original agent
PIDs, sessions, artifacts, and pending input. It removes only its own test units
and data. It does not deploy or restart installed Palmagent services.

## Shared native sessions

Dispatch can attach Palmagent to a Codex session on its native shared app-server.
The local terminal and browser then send input to one execution through that server. Palmagent uses the local `codex app-server proxy` transport, verifies the
provider home, thread identity, working directory and direct-input capability, and
joins that thread. The control socket is discovered from the registered native
process and its boot/start identity, so another daemon sharing the same provider
home is not substituted. An unloaded idle thread may rejoin that verified server.
Palmagent does not start another app-server.

A connected session stays writable with its terminal open. Its session details offer
an explicit terminal command targeting the same Unix socket; this does not
release browser control. Model and effort can be selected in the browser for the next
turn or a queued message. Default resolves against the connected Codex configuration
and model catalog. Permissions remain managed by the native session. Input, questions,
approval decisions and turn interrupts use the shared connection. **Send now** steers an active turn immediately; a queued message waits
for the current turn to complete. Native events supply both clients' conversation
content; stable provider identities prevent duplicate
history when Palmagent reconnects or restarts. The database commits imported event
identities together with their events and connection state. Cumulative text snapshots
import only the unseen suffix, including after reconnects with different chunk
boundaries. Completed history is fetched on connection, not after every turn.

Connection loss retains shared ownership and the browser draft. Palmagent reconnects
without launching a replacement writer. An unconfirmed message is retained as unknown
and is never automatically resent. Stopping a turn requests a provider interrupt;
it does not terminate the daemon or the local terminal. Closing Palmagent disconnects
its client only.

The shared path requires a Codex CLI and daemon exposing the proxy, loaded-thread
metadata and shared input APIs. The older standalone execution compatibility range
does not imply these capabilities. Sessions running outside that daemon, unsupported
provider versions, and Claude Code sessions retain the existing read-only preview and
exit-based handoff. Existing dispatched previews automatically attempt to connect;
they keep their checked transcript cursor to avoid duplicating imported history,
including when the provider exposes paginated history. Undispatched local sessions
are never discovered or attached. No process is killed to convert a standalone session.

For a local native protocol smoke with an installed Codex CLI supporting shared
sessions, run `node --import tsx apps/server/scripts/shared-session-live-smoke.mjs`
from the repository root. It starts one isolated native server and a local model
fixture, alternates terminal and browser inputs, checks live text and Send now during
an active local turn, reconnects an unloaded thread, and verifies that the terminal
still works after the browser client disconnects. It uses no account
credentials or live model quota.
