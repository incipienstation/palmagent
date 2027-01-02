# 0034. Assign authenticated application services to Go

- Date: 2027-01-02
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1254](https://github.com/incipienstation/palmagent/pull/1254) on [2027-01-02](https://github.com/incipienstation/palmagent/commit/605efd013cb00262f807e43fea094c7d67c7b423)
- Implementation review: [The gateway matches the session and origin, consumes the attach ticket once and closes the connection on revocation](https://github.com/incipienstation/palmagent/blob/605efd013cb00262f807e43fea094c7d67c7b423/apps/task-watch/internal/owner/terminal.go#L125-L231)

## Question and constraints

Terminal upgrades, file downloads and login proofs depend on the same session and revocation
state as Task reads. A second stateful gateway complicates revocation. Terminals must survive
web replacement, attachment readers must respect retention and workers must never repeat an
uncertain delivery.

## Decision

Extend the existing Go owner. Admit one-use terminal tickets on the private API, authorize
the public WebSocket and bridge frames to the private host. Keep the PTY, screen and writer
epoch in the [retained terminal host](0032-retain-native-terminals.md). Serve public PWA files
in a separate Go process with a parent lease and no credentials.

Own attachment publication, expiry, reconciliation and authorized project downloads in Go.
Share Task edits and active pull request refresh policy with the writer. Derive Pinky report
attempts, recovery and wake deadlines from its own store. Use receipt notifications and
one-shot deadlines. Refresh linked open pull requests only while the consumer is active.

Verify WebAuthn and exchange OAuth codes in Go. Bind grants to the current authorization state
and consume them once. Keep browser endpoints, credential discovery, provider calls and
product-specific composition in TypeScript. This extends the [backend boundary](0025-backend-ownership.md).

## Options and rationale

Keeping authorization and the public upgrade on separate servers needs a second live session
check across processes. A new gateway would also add another listener and deployment unit.
The current owner can authorize from committed data and follow local changes without polling.

## Consequences

Login proofs and WebSocket framing add dependencies to the owner. Bound ticket lifetime,
connection counts, frame sizes and upstream requests. A corrupt attachment must fail before
streaming. Preserve legacy routes for compatible source launches and isolated Pinky reads.
A need for stronger fault isolation would warrant reviewing the process boundary again.

## Follow-up

Verify the [file contract](0029-reply-files.md) and revocation on each gateway change.
Measure the combined binary and retained memory as capabilities grow.

## References

- Implementation PRs: [#1254](https://github.com/incipienstation/palmagent/pull/1254)
- Tests: [HTTP contracts](../../apps/server/tests/integration/http.test.ts), [passkeys](../../apps/server/tests/modules/auth/webauthn.test.ts), [worker recovery](../../apps/task-watch/internal/pinky/store_test.go), [OAuth exchange](../../apps/task-watch/internal/login/oauth_test.go), [pull request refresh](../../apps/task-watch/internal/owner/pulls_test.go)
- Discussion and other evidence: [Runtime ownership](../RUST-MIGRATION.md), [Task runtime](../TASK_RUNTIME.md)
