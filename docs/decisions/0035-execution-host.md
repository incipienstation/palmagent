# 0035. Run the execution host in Go with a private provider adapter

- Date: 2027-01-02
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1254](https://github.com/incipienstation/palmagent/pull/1254) on [2027-01-02](https://github.com/incipienstation/palmagent/commit/605efd013cb00262f807e43fea094c7d67c7b423)
- Implementation review: [The retained Go host batches consecutive text events and settles only the matching pending command](https://github.com/incipienstation/palmagent/blob/605efd013cb00262f807e43fea094c7d67c7b423/apps/task-watch/internal/execution/host.go#L178-L273)

## Question and constraints

A web restart must preserve provider input, queued answers, event order and pending receipts.
Retained releases must finish under their own verified host. A provider adapter can block or
fail independently of the journal. An ambiguous side effect cannot be replayed safely.

## Decision

The daemon selects the retained release's Go host for `executionHost: 1`. Verify its artifact
and launch descriptor. The host claims the execution, owns the journal in process, groups
consecutive text under pressure, claims commands before dispatch and persists completion.
A private TypeScript child adapts SDK calls and provider events. Use inherited pipes with
bounded frames. Forward claimed command IDs and keep command bodies in the journal. The
Go ACP process adapter supervises the transport and validates message framing.

## Options and rationale

A separate journal peer for every new provider host duplicates process supervision.
Porting each provider SDK would couple transport changes to provider-specific semantics.
An in-process journal keeps ordering and durable command ownership together while retaining
the existing provider implementations.

## Consequences

Provider process loss must settle the execution and close private pipes. Hold subsequent
events behind pending commits. A crash after a command claim can leave an uncertain receipt.
Older releases keep their original Node entrypoint and journal peer. The provider child
still needs a compatible Node runtime.

## Follow-up

Revisit the adapter after provider-native replacements pass restart, answer, stop, output
and busy-writer tests. Preserve [retained projection](0030-project-retained-executions.md)
and [process isolation](0026-runtime-boundaries.md) across upgrades.

## References

- Implementation PRs: [#1254](https://github.com/incipienstation/palmagent/pull/1254)
- Tests: [Execution contracts](../../apps/server/tests/integration/execution.test.ts), [daemon selection and readiness](../../apps/server/tests/integration/native-script-runtime.test.ts)
- Discussion and other evidence: [Retained identity and claim](https://github.com/incipienstation/palmagent/blob/605efd013cb00262f807e43fea094c7d67c7b423/apps/task-watch/internal/execution/host.go#L361-L406), [Execution journal](../RUST-MIGRATION.md#execution-journal)
