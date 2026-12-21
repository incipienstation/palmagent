# 0004. Count client-device categories independently

- Date: 2026-11-30
- Status: Proposed
- Implementation: Implemented
- Review question: Should independent counts per app open remain the reporting unit after renewed consent?

## Question and constraints

How can maintainers see which client environments people use while preserving installation-level
consent, bounded metric storage and the distinction between server and client measurements?

## Decision

Count one open per loaded app after the owner accepts device reporting. Aggregate each
category independently on the installation. Keep browser family and major version together so
a version number identifies a meaningful compatibility group.

## Options and rationale

Attaching all dimensions to every HTTP measurement would multiply the number of time series
and weight clients by their request rates. Counting unique devices would require recognizing
returning devices. Independent counters answer which environments account for app opens
without retaining a device identifier or combinations of unrelated attributes.

## Consequences

Reloads contribute additional opens. Counts support distribution estimates for each
dimension. Investigating latency for a particular client environment would need a separate
measurement and review of its disclosure and series limits.

## Follow-up

The [collection policy](../TELEMETRY.md#client-device-categories) describes the current consent
boundary. A change to unique-device counts would reopen this choice.

## References

- Implementation PRs: [#839](https://github.com/incipienstation/palmagent/pull/839)
- Tests: [Bounded client opens and renewed consent](../../apps/server/tests/modules/telemetry/telemetry.test.ts), [Disclosure before sharing](../../apps/web/tests/e2e/telemetry.spec.ts)
