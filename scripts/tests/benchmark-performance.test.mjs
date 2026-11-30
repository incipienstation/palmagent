import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, summarize } from '../benchmark-performance.mjs';

test('benchmark keeps tail latency and throughput; comparisons reject different workloads', () => {
  const typical = summarize(Array.from({ length: 101 }, (_, i) => 101 - i), 2020);
  assert.deepEqual(typical, { samples: 101, p50Ms: 51, p95Ms: 96, p99Ms: 100, requestsPerSecond: 50 });

  const fast = { ...typical, p50Ms: 25, p95Ms: 48, p99Ms: 50, requestsPerSecond: 100 };
  const slow = { ...typical, p50Ms: 110, p95Ms: 190, p99Ms: 210, requestsPerSecond: 25 };
  const report = { schemaVersion: 1, context: { fixture: 'tasks-v1', concurrency: 1 }, rounds: [slow, fast, typical] };
  const faster = { ...report, rounds: [fast, slow, fast] };
  const delta = compare(report, faster);
  assert.deepEqual(delta.p95Ms, { baseline: 96, candidate: 48, changePercent: -50 });
  assert.deepEqual(delta.requestsPerSecond, { baseline: 50, candidate: 100, changePercent: 100 });
  assert.throws(() => compare(report, { ...faster, context: { fixture: 'empty-v1', concurrency: 1 } }), /context differs/);
});
