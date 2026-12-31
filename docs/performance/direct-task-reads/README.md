# Direct Rust read experiment

The native loopback listener serves five GET routes and routine definition writes.
The same-origin ingress selects which of these routes send traffic directly to Rust.
All other requests go to the [normal Go gateway](../../RUST-MIGRATION.md#read-routing).
The experiment is optional. Both listeners use the same committed data and
the same retained routine scheduler.

| Route | Selection |
| --- | --- |
| `/api/routines` | POST |
| `/api/routines/:id` | PATCH, DELETE |
| `/api/usage` | GET |
| `/api/tasks/:id/history/details` | GET |
| `/api/tasks/:id/history/steps` | GET |
| `/api/tasks/:id/history` | GET with `format=transcript` |
| `/api/tasks/:id/history/changes` | GET with `format=transcript` |

Rust verifies the existing session cookie against committed SQLite sessions on every request,
including absolute login lifetime and revocation. The TypeScript coordinator handles login
ceremonies and projection repair. The Go Task owner bootstraps the schema and persists session changes, events
and projections. It commits each projection with its events. The optional Rust reader rejects
dirty or incompatible projections and never calls back into the coordinator.

Each Rust read pool permits up to 16 waiting requests for at most 250 ms. Transcript and
activity reads each use four independent read-only SQLite connections. Usage keeps one worker
and its shared aggregation cache to avoid duplicate full scans. Database reads, response validation
and JSON encoding run inside worker leases. Cancelling an HTTP request does not release a worker
still executing. Queue overflow or expiry returns 503. Page budgets and writer ownership are unchanged.
The public boundary preserves request and response validation, task existence checks, JSON value semantics,
error codes and security/cache headers. Transport serialization can change key order or number
spelling. Response JSON values remain equivalent. Operation details, content chunks, raw history,
SSE, WebSockets, login, health and static files use their normal gateway routes.

## Enable in a native installation

1. Use a clean identified build containing this listener implementation and advertising `taskReadHttp: 1` and `routineWriteHttp: 1`, with the native application runtime.
   Disable telemetry sharing in the validation installation.
2. Set `NATIVE_READ_HTTP_PORT=4001` in the installation `install.env`, using a free port different
   from `PORT`. Run `palmagent setup --dry-run`, inspect the plan, then apply with `palmagent setup`.
   Setup and updates preserve this setting for the native supervisor. Legacy installations reject it.
   Rust binds only the IPv4 loopback address. Startup sends the validated auth settings through the
   existing owner-only application socket. The public listener exposes no private control APIs.
3. Apply the [routing map](nginx-routing.conf) to the existing same-origin ingress, adapting only
   the two example upstream addresses. Its default upstream is the Go gateway. Preserve
   the existing TLS, cookie forwarding, WebSocket and streaming settings. Do not add cross-origin
   browser requests or fall back to the gateway when the Rust route fails.
4. Check authenticated, unauthenticated, expired and revoked sessions. Verify the selected routes
   hit Rust and an unchanged route such as `/api/health` still reaches the coordinator. The loopback listener is
   independently authenticated even when bypassing the ingress. Run `palmagent connection diagnose`
   after cutover. With the listener configured, it requires the Rust response marker and matching
   version on all five routes using a temporary authenticated session, then checks the ordinary Task stream.
   The probe uses nonexistent task IDs, so it does not retrieve conversation contents.

The port setting starts the listener. The operator controls ingress routing. Normal installations
remain unchanged until both steps are applied. Browser-facing HTTP/SSE/WebSocket contracts and
operator CLI/plugin compatibility are unchanged. The API coordinator disables the listener during
an orderly shutdown. After a crash it can continue serving committed reads until owner recovery.
The next startup reapplies configuration. Native process exit closes it as well.

### Route routine definition writes

When the listener is running, the routing map sends `POST /api/routines` and
`PATCH` or `DELETE /api/routines/:id` directly to Rust. Existing installations can keep
their current ingress rules during an upgrade. The former `NATIVE_ROUTINE_WRITES` setting
is ignored and the next setup rewrite drops it. Before switching ingress, send an authenticated
same-origin POST with malformed JSON to the loopback listener and check for HTTP 400 and the
`X-Palmagent-Read-Runtime: rust` response header.
The listener applies the configured session and origin checks, client version guard and 1 MiB
body limit. Successful responses contain the committed routine from the same serialized writer
that serves the private application socket. Rust submits the command to the retained Go
scheduler. Avoid automatic retries on writes after a lost response.

Manual run and stop reach the coordinator. The scheduler pushes revision changes over the
private status socket and the coordinator publishes routine invalidations. After an API crash the retained
Rust process can still accept definition requests until the next owner reconfigures the listener.
To roll back just the writes, remove the two routine rules and reload ingress. Both paths use the same committed definitions.

To roll back routing, point all ingress requests back to the Go gateway. Then unset `NATIVE_READ_HTTP_PORT`
in `install.env` and apply `palmagent setup`. Startup disables any retained direct listener. No schema migration or data
conversion is required. Never expose the private application control socket through the ingress.

## Compare one change at a time

Keep the release, database, session, machine and browser fixed. Alternate the default
gateway and optional Rust upstream after warmup. Use one and four concurrent reads.
Check response parity, HTTP p50 and p95, successful throughput, 503 counts and the
combined resources of all participating processes. Keep health on the ordinary
route as a control. Test usage cache invalidation and reads immediately after a write
separately from warm reads.

For a reader change, run the previous and proposed gateways against separate
temporary databases with identical synthetic events. Use the same Rust reader as a
control. Check parsed JSON equality before timing, reject unexpected coordinator
requests, and rotate all six orders of the three readers in short blocks per route.
Report the mix and per-route results separately. A representative warm workload uses
equal numbers of usage reads, the latest 30 of 120 messages, changes after message
100, the first 50 of 55 operations and tool events 1 through 32. Time through the
last response byte. Keep authenticated missing-Task probes separate from successful
reads because they exercise authorization and routing without fetching a transcript.

The direct Rust listener emits fixed `http.read.*` and `read.queue.*` observations.
A direct Go response bypasses the coordinator timing middleware. Use a client-side
clock to compare the complete request in either arm. See
[measurement definitions](../../TELEMETRY.md#direct-task-read-measurements).
Historical comparisons between Node-mediated and direct Rust responses describe
their original releases. They do not measure the installed Go gateway.
