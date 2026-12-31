# Follow committed project Task events

The optional Go reader serves one local installation over a private Unix socket.
The Go client prints one JSON line per event with its sequence, kind, timestamp and
payload byte count. Use this for local inspection and timing. The default server and installation
package start and run independently of the optional reader and clients.

For end-to-end measurements of the installed path, see the
[provider to browser comparison](backend-stream.md).

## Build and run

Use Linux and Go 1.26 or later.
From the repository root, run the following commands. Set `DATABASE` to the absolute
path of the project database and `TASK_ID` to the project Task to observe. Use the
installation owner account and a fresh private directory.

```sh
mkdir -p target/debug
(cd apps/task-watch && go build -mod=readonly -o ../../target/debug/task-watch .)
socket_dir=$(mktemp -d)
target/debug/task-watch task-stream "$DATABASE" "$socket_dir" &
reader=$!
```

Once `tasks.sock` is present, run the client in the same shell.

```sh
target/debug/task-watch -dir "$socket_dir" -task "$TASK_ID" -after 0
```

Add `-follow` to continue after catch-up. Stop with Ctrl+C. On reconnect, pass the
last fully consumed `seq` to `-after` with the same Task ID. Zero starts at the
beginning. A replay has a 30-second deadline and stops at its initial committed
head. Each page uses a fresh SQLite snapshot. A gap, missing Task or cursor beyond
the current head fails the request. A failed stream can have already printed complete
lines. The page's `through` value describes the head and can exceed the last returned
sequence. Always resume from the last processed event.

The socket carries complete event payloads. Treat it as private as the database.
The client omits payloads by default. Only use `-payload` when the output destination
can hold sensitive content. Base64 preserves the original JSON bytes. The reader
does not fetch attachments. Stop it and remove the empty socket directory when done.

```sh
kill "$reader"
wait "$reader"
rmdir "$socket_dir"
```

## Go API in development

Daemon-backed releases bundle the Go owner for both supported Linux architectures.
On Linux, `pnpm dev` builds the local API incrementally and selects the Go
Task and Pinky owners. Stop any prior coordinator before starting another.
To supply a prebuilt API on a disposable database, use absolute paths.

```sh
mkdir -p target/debug
(cd apps/task-watch && CGO_ENABLED=0 go build -mod=readonly -o ../../target/debug/palmagent-api ./cmd/palmagent-api)
PALMAGENT_GO_API="$PWD/target/debug/palmagent-api" DISPATCHER_DB="$DATABASE" pnpm --filter @palmagent/server dev
```

The coordinator creates a private directory, passes the runtime lease, and
starts the worker. No extra reader process or gRPC socket is needed. On a
canonical project transcript stream, the gateway reads the initial snapshot and sends
newer committed cursors as soon as the connection can accept them. While a
write is blocked, only the latest pending cursor is kept. A client can fetch
all changes through that cursor. The stream is idle between commits.
The browser starts a projected read when eligible, allows one in-flight read
and spaces consecutive live read starts by 50 ms. The first page can catch up
through the newest committed head. Continuations stay within that snapshot.
The Go listener checks the session at delivery and expiry.
It watches database changes to catch revocation by a separate administrator.
The gateway registers for commits before rereading the head to cover the interval
between the snapshot and the subscription. The feature adapter supplies
live metadata, account limits, updates and keepalives. A legacy reference
that requires its parser reopens through the full route before any frame
reaches the browser. Reconnect through the same authenticated routes.

A broken stream closes the connection. Reconnect using the same Task ID and
resume from the last applied sequence. To revert a source checkout, stop the
server, unset `PALMAGENT_GO_API` and use `pnpm --filter @palmagent/server start`.
For a packaged installation,
use the previous compatible release. Never start two writers against one database.

```sh
(cd apps/task-watch && go test -mod=readonly ./... && go test -race ./...)
export PALMAGENT_TEST_TASK_API="$PWD/target/debug/palmagent-api"
(cd apps/server && node --import tsx --test --test-name-pattern='Go history stream|native queue|retained journal|application replacement' tests/integration/http.test.ts tests/integration/native-task-owner.test.ts tests/integration/execution.test.ts)
```

## Limits and verification

The optional raw gRPC reader admits eight diagnostic subscriptions in total. Each has a single-slot channel. Only the raw replay method reads payloads, at
most 128 events or 256 KiB of kind and payload per page, allowing one larger event
up to 3 MiB. Larger events fail explicitly. Followers register Linux file notifications before the first snapshot.
Changes to the database or journal trigger a fresh read after a short coalescing delay.
File activity alone never advances the cursor. A lost watch ends the subscription.
Readers release their transactions before waiting for file or network activity.
Browser delivery uses the writer's commit notifications directly.

```sh
python3 apps/task-watch/tests/contract.py target/debug/task-watch target/debug/task-watch
(cd apps/task-watch && go test -bench Replay -benchmem -count=3)
```

The benchmark compares warmed Go endpoints on Unix sockets. Each iteration replays
4,096 synthetic events in pages of 128. Both transports preserve opaque payload bytes,
so the HTTP baseline uses JSON's base64 byte encoding. This isolates transport and
codec costs. It excludes SQLite, the diagnostic reader, live arrival timing and UI rendering.

## Contract changes

Edit [events.proto](../../packages/protocol/palmagent/tasks/v1/events.proto).
Keep field numbers stable and reserve retired numbers. Regenerate the checked-in Go bindings from the repository
root with the versions recorded in the generated headers.

```sh
protoc -I packages/protocol --go_out=apps/task-watch --go_opt=module=palmagent/task-watch \
  --go-grpc_out=apps/task-watch --go-grpc_opt=module=palmagent/task-watch palmagent/tasks/v1/events.proto
```
