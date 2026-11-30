# 0002. Count client-device categories independently

- Date: 2026-11-30
- Status: Proposed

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

## References

- [Collection policy and metric interpretation](../TELEMETRY.md#client-device-categories)
