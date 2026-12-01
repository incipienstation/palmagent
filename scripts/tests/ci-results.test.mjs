import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { requireSuccessfulChecks } from '../ci-results.mjs';

function results(outputs = {}) {
  return {
    scope: { result: 'success', outputs: { types: 'false', tooling: 'false', server: 'false', web: 'false', package: 'false', ...outputs } },
    pwa: { result: 'skipped' }, tooling: { result: 'skipped' }, server: { result: 'skipped' }, web: { result: 'skipped' }, native: { result: 'skipped' }, package: { result: 'skipped' }, standalone: { result: 'skipped' },
  };
}

test('each scope requires its selected jobs, including package jobs on trusted PRs', () => {
  function checkScope(outputs, trusted, required) {
    const jobs = results(outputs);
    for (const lane of required) jobs[lane].result = 'success';
    requireSuccessfulChecks(jobs, trusted);
    for (const lane of required) {
      const skipped = { ...jobs, [lane]: { result: 'skipped' } };
      assert.throws(() => requireSuccessfulChecks(skipped, trusted), new RegExp(lane));
    }
  }
  for (const trusted of [true, false]) {
    checkScope({}, trusted, []);
    checkScope({ types: 'true' }, trusted, ['tooling']);
    checkScope({ tooling: 'true' }, trusted, ['tooling']);
    checkScope({ server: 'true' }, trusted, ['server']);
    checkScope({ web: 'true' }, trusted, ['pwa', 'web']);
  }
  checkScope({ package: 'true' }, true, ['pwa', 'native', 'package', 'standalone']);
  checkScope({ web: 'true', package: 'true' }, false, ['pwa', 'web']);
});

test('failed, cancelled or missing job results block validation even for optional jobs', () => {
  for (const required of ['true', 'false']) {
    const jobs = results({ server: required });
    for (const result of ['failure', 'cancelled', undefined]) {
      jobs.server.result = result;
      assert.throws(() => requireSuccessfulChecks(jobs, true), /server/);
    }
    delete jobs.server;
    assert.throws(() => requireSuccessfulChecks(jobs, true), /server/);
  }
  const optional = results();
  optional.server.result = 'success';
  requireSuccessfulChecks(optional, true);
});

test('scope failures and malformed selection outputs block validation', () => {
  assert.throws(() => requireSuccessfulChecks({}, true), /scope/);
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    const value = results(); value.scope.result = result;
    assert.throws(() => requireSuccessfulChecks(value, true), /scope/);
  }
  for (const output of ['types', 'tooling', 'server', 'web', 'package']) {
    const value = results(); delete value.scope.outputs[output];
    assert.throws(() => requireSuccessfulChecks(value, true), /outputs/);
    value.scope.outputs[output] = true;
    assert.throws(() => requireSuccessfulChecks(value, true), /outputs/);
  }
});

test('CLI parses Actions outputs and exits nonzero for invalid evidence', () => {
  const run = (value, trusted = 'true') => execFileSync(process.execPath, ['scripts/ci-results.mjs'], {
    env: { ...process.env, RESULTS: value, TRUSTED_PR: trusted }, stdio: 'pipe',
  });
  const skippedPackage = JSON.stringify(results({ package: 'true' }));
  run(JSON.stringify(results()), 'true');
  run(skippedPackage, 'false');
  assert.throws(() => run(skippedPackage, 'true'), { status: 1 });
  assert.throws(() => run('invalid'), { status: 1 });
  assert.throws(() => run(JSON.stringify(results()), ''), { status: 1 });
});
