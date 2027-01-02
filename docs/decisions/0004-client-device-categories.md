# 0004. Count client-device categories independently

- Date: 2026-11-30
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#839](https://github.com/incipienstation/palmagent/pull/839) on [2026-11-30](https://github.com/incipienstation/palmagent/commit/811067a07020315282c1965df711898ca31d6870)
- Implementation review: [The producer counts each client category independently](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/telemetry/adapters/outbound/producer.ts#L72-L82)

## Question and constraints

How can maintainers see which client environments people use while preserving installation-level
consent, bounded metric storage and the distinction between server and client measurements?

## Decision

After the owner accepts device reporting, let each signed-in page attempt one report.
The [client](../../apps/web/src/pages/settings/model/useTelemetrySettings.ts) checks that sharing is
available and enabled. It defers reporting while it detects a server version mismatch.
Once it attempts a report, navigation and returning to the tab cannot repeat it.

For each received report the [producer](../../apps/server/src/modules/telemetry/adapters/outbound/producer.ts)
counts device class, OS family, browser family, browser version and viewport width range
independently. Include the family with the major version so a version identifies a
meaningful compatibility group.

## Options and rationale

Attaching all dimensions to every HTTP measurement would multiply the number of time series
and weight clients by their request rates. Counting unique devices would require recognizing
returning devices. Independent counters answer which environments account for app opens
without retaining a device identifier or combinations of unrelated attributes.

## Consequences

Reloads and new tabs can contribute additional opens. A failed report can leave an
open uncounted. The producer limits new browser-version series and caps counts per
batch. Estimate shares within one dimension at a time. Measuring latency for a specific
client environment would need a separate disclosure and review of series limits.

## Follow-up

The [version 3 preference](../../apps/server/src/modules/telemetry/adapters/outbound/preference.ts)
preserves earlier opt-outs. Earlier opt-ins need a new disclosure covering device
categories and 180-day retention. Revisit the [collection policy](../TELEMETRY.md#client-device-categories)
before counting unique devices or combining dimensions.

## References

- Implementation PRs: [#839](https://github.com/incipienstation/palmagent/pull/839)
- Tests: [Independent counts, opt-outs and renewed consent](../../apps/server/tests/modules/telemetry/telemetry.test.ts), [Disclosure and one report across visibility changes](../../apps/web/tests/e2e/telemetry.spec.ts)
