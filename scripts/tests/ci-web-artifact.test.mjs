import assert from 'node:assert/strict';
import test from 'node:test';
import { findArtifact, retryTransfer, waitForArtifact } from '../ci-web-artifact.mjs';

const artifact = { name: 'ci-pwa', id: 123, expired: false, workflow_run: { id: 42 } };
const listing = (...artifacts) => ({ total_count: artifacts.length, artifacts });

test('parallel preparation waits for the run artifact, including reuse on a failed-job rerun', async () => {
  let time = 0;
  const expired = { ...artifact, id: 456, expired: true };
  const pages = [listing({ name: 'unrelated' }), listing(expired), listing(artifact)];
  const result = await waitForArtifact({ runId: '42', now: () => time, sleep: async ms => { time += ms; },
    query: async () => pages.shift() });
  assert.deepEqual(result.artifact, artifact);
  assert.ok(time > 0);
  assert.equal(result.seconds, (time / 1000).toFixed(1));

  const retained = await waitForArtifact({ runId: '42', query: async () => listing(artifact),
    sleep: () => assert.fail('an available artifact must be returned immediately') });
  assert.equal(retained.artifact.id, artifact.id);
});

test('missing, ambiguous, malformed, cross-run and unavailable artifacts fail closed without rebuilding', async () => {
  let time = 0;
  await assert.rejects(waitForArtifact({ runId: '42', timeout: 10, now: () => time,
    sleep: async ms => { time += ms; }, query: async () => listing() }), /bounded wait/);
  for (const response of [listing(artifact, artifact), listing({ ...artifact, expired: 'false' }),
    listing({ ...artifact, workflow_run: { id: 41 } }), listing({ ...artifact, id: '123' }),
    { total_count: 101, artifacts: [artifact] }]) {
    await assert.rejects(waitForArtifact({ runId: '42', query: async () => response }));
  }
  await assert.rejects(waitForArtifact({ runId: '42', query: async () => { throw new Error('API unavailable'); } }), /API unavailable/);
});

test('retries incomplete listings and transient archive failures', async () => {
  let reads = 0;
  const sleep = async () => {};
  const partial = { total_count: 2, artifacts: [{ ...artifact, id: 456 }] };
  // A producer must not treat a partial listing as a cache miss and start a second build.
  assert.throws(() => findArtifact(partial, '42'), /incomplete/i);
  const result = await waitForArtifact({ runId: '42', sleep, query: () => ++reads === 1 ? partial : listing(artifact) });
  assert.equal(result.artifact.id, artifact.id);
  const failure = status => Object.assign(new Error('archive unavailable'), { stderr: `gh: error (HTTP ${status})` });
  let downloads = 0;
  assert.equal(await retryTransfer(() => {
    if (++downloads === 1) throw failure(404);
    return 'downloaded';
  }, { archive: true, sleep }), 'downloaded');
  await assert.rejects(retryTransfer(() => { throw failure(403); }, {
    archive: true, sleep: () => assert.fail('permission errors must surface immediately'),
  }), /archive unavailable/);
  await assert.rejects(retryTransfer(() => { throw failure(404); }, { archive: true, sleep }), /archive unavailable/);
});
