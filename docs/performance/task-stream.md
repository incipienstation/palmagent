# Follow committed project Task events

The optional Rust reader serves one local installation over a private Unix socket.
The Go client prints one JSON line per event with its sequence, kind, timestamp and
payload byte count. Use this for local inspection and timing. The default server and installation
package start and run independently of the optional reader and clients.

## Build and run

Use Linux, the repository Rust toolchain, a proto3-capable `protoc` and Go 1.26 or later.
From the repository root, run the following commands. Set `DATABASE` to the absolute
path of the project database and `TASK_ID` to the project Task to observe. Use the
installation owner account and a fresh private directory.

```sh
cargo build --locked -p palmagent-runtime --features task-stream
(cd apps/task-watch && go build -mod=readonly -o ../../target/debug/task-watch .)
socket_dir=$(mktemp -d)
target/debug/palmagent-runtime task-stream "$DATABASE" "$socket_dir" &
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

## Optional Go API

For a development server, leave the Rust reader running and use the same private
directory. Run these commands from the repository root as the installation owner.
Use an isolated development database and a single server process that owns writes.

```sh
(cd apps/task-watch && go build -mod=readonly -o ../../target/debug/palmagent-api ./cmd/palmagent-api)
target/debug/palmagent-api -dir "$socket_dir" &
api=$!
```

After `api.sock` appears, start the gateway with its usual authentication settings.

```sh
DISPATCHER_DB="$DATABASE" PALMAGENT_TASK_STREAM_DIR="$socket_dir" pnpm --filter @palmagent/server dev
```

Opening a project Task uses the existing `/api/stream?task=…&format=transcript`
route. The gateway checks the session and opens `GET /v1/history` on `api.sock`.
Go calls `WatchHistory` on `tasks.sock`. Both sockets require the same owner and
private permissions. The reader checks the database device and inode at subscription.
The private SSE data is a decimal committed sequence. The first head establishes
readiness and repeated heads every five seconds keep idle connections alive.
Advances beyond the initial browser snapshot produce `history-change` frames.
The browser fetches transcript changes through REST. Pinky, global, snapshot-only
and full event streams continue using local delivery.

A missing service, wrong database or exhausted reader pool returns HTTP 503 at
connection time. An interruption closes the stream. Reconnecting takes a fresh
snapshot. To return to local delivery, stop the gateway, unset
`PALMAGENT_TASK_STREAM_DIR` and restart it. Stop Go with `kill "$api"` and
`wait "$api"` before stopping the reader and removing the directory.

To exercise the route with temporary data, build both binaries, install workspace
dependencies and run the following from the repository root.

```sh
export PALMAGENT_TEST_TASK_READER="$PWD/target/debug/palmagent-runtime"
export PALMAGENT_TEST_TASK_API="$PWD/target/debug/palmagent-api"
(cd apps/server && node --import tsx --test --test-name-pattern='Go history stream' tests/integration/http.test.ts)
```

## Limits and verification

The reader admits eight subscriptions in total, including one per connected Go API
client. Each has a single-slot channel. Only the raw replay method reads payloads, at
most 128 events or 256 KiB of kind and payload per page, allowing one larger event
up to 3 MiB. Larger events fail explicitly. Idle followers check for commits every
25 ms. They release their read transactions before waiting for new rows or network
capacity. The history method polls at the same interval and can coalesce a burst
into a single head, regardless of payload size.

```sh
python3 apps/task-watch/tests/contract.py target/debug/palmagent-runtime target/debug/task-watch
(cd apps/task-watch && go test -bench Replay -benchmem -count=3)
```

The benchmark compares warmed Go endpoints on Unix sockets. Each iteration replays
4,096 synthetic events in pages of 128. Both transports preserve opaque payload bytes,
so the HTTP baseline uses JSON's base64 byte encoding. This isolates transport and
codec costs. It excludes SQLite, the Rust reader, live arrival timing and UI rendering.

## Contract changes

Edit [events.proto](../../packages/protocol/palmagent/tasks/v1/events.proto).
Keep field numbers stable and reserve retired numbers. Rust generates its server
during the optional build. Regenerate the checked-in Go bindings from the repository
root with the versions recorded in the generated headers.

```sh
protoc -I packages/protocol --go_out=apps/task-watch --go_opt=module=palmagent/task-watch \
  --go-grpc_out=apps/task-watch --go-grpc_opt=module=palmagent/task-watch palmagent/tasks/v1/events.proto
```
