import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { localScope, requireVerificationNode, runVerification, verificationSteps } from '../lib/local-verification.mjs';

const full = { types: true, tooling: true, server: true, web: true, package: true };
const none = { types: false, tooling: false, server: false, web: false, package: false };

function fixture(t, cleanup = () => {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'palmagent-local-verification-'));
  t.after(() => { cleanup(cwd); rmSync(cwd, { recursive: true, force: true }); });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test.invalid', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (path, value) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), value);
  };
  git('init', '-b', 'develop');
  write('README.md', 'base\n'); write('apps/server/old.ts', 'base\n');
  git('add', '.'); git('commit', '-m', 'base');
  return { cwd, git, write, base: git('rev-parse', 'HEAD') };
}

test('verification requires the exact repository Node version', t => {
  const { cwd, write } = fixture(t);
  write('.nvmrc', '24.21.0\n');
  requireVerificationNode(cwd, '24.21.0');
  assert.throws(() => requireVerificationNode(cwd, '24.14.0'), /requires Node 24.21.0; running 24.14.0/);
  write('.nvmrc', '24\n');
  assert.throws(() => requireVerificationNode(cwd, '24.21.0'), /exact Node version/);
});

test('local scope includes earlier commits, staged reversals, untracked files, and renames', t => {
  const { cwd, git, write, base } = fixture(t);
  write('apps/web/README.md', 'docs\n');
  assert.deepEqual(localScope(cwd, base).scope, none);
  write('apps/server/old.ts', 'staged\n'); git('add', 'apps/server/old.ts');
  write('apps/server/old.ts', 'base\n');
  assert.equal(localScope(cwd, base).scope.server, true);
  write('apps/web/new.ts', 'code\n');
  assert.equal(localScope(cwd, base).scope.web, true);
  git('add', '.'); git('commit', '-m', 'code');
  write('README.md', 'later docs\n'); git('add', '.'); git('commit', '-m', 'docs');
  assert.equal(localScope(cwd, base).scope.web, true);
  mkdirSync(join(cwd, 'docs'));
  git('mv', 'apps/server/old.ts', 'docs/moved.md');
  const result = localScope(cwd, base);
  assert(result.paths.includes('apps/server/old.ts'));
  assert(result.paths.includes('docs/moved.md'));
  assert.equal(result.scope.server, true);
});

test('named bases refresh before selection and failed refresh never trusts stale refs', t => {
  const { cwd, git, write } = fixture(t);
  const remote = mkdtempSync(join(tmpdir(), 'palmagent-base-'));
  t.after(() => rmSync(remote, { recursive: true, force: true }));
  execFileSync('git', ['init', '--bare', remote], { stdio: 'pipe' });
  git('remote', 'add', 'origin', remote); git('push', 'origin', 'develop');
  write('README.md', 'updated\n'); git('add', '.'); git('commit', '-m', 'base update');
  git('push', 'origin', 'develop');
  const currentBase = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/develop', git('rev-parse', 'HEAD~1'));
  write('apps/web/README.md', 'docs\n');
  const result = localScope(cwd);
  assert.equal(result.base, currentBase);
  assert.deepEqual(result.scope, none);
  git('remote', 'set-url', 'origin', join(remote, 'unavailable'));
  assert.deepEqual(localScope(cwd).scope, full);
  assert.deepEqual(localScope(cwd, '0'.repeat(40)).scope, full);
});

test('CLI plans only publication checks by default and selects regressions on demand', t => {
  const { cwd, git, write } = fixture(t);
  write('scripts/verify-local.mjs', readFileSync(resolve('scripts/verify-local.mjs'), 'utf8'));
  symlinkSync(resolve('scripts/lib'), join(cwd, 'scripts/lib'), 'dir');
  git('add', '.'); git('commit', '-m', 'verifier');
  const base = git('rev-parse', 'HEAD');
  const plan = (...args) => execFileSync(process.execPath,
    ['scripts/verify-local.mjs', '--plan', '--base', base, ...args], { cwd, encoding: 'utf8' });
  write('apps/web/src/Inbox.tsx', 'changed');
  write('apps/server/old.ts', 'backend');
  assert.match(plan(), /^Checks: outgoing-content$/m);
  assert.equal(plan('--adr'), 'Checks: outgoing-content, decisions\n');
  for (const option of [['--extended'], ['--resume', 'earlier-run']]) {
    assert.match(plan(...option), /^Checks: .*web-build, web-tests$/m);
  }
  const unavailable = spawnSync(process.execPath, ['scripts/verify-local.mjs', '--plan', '--base', '0'.repeat(40)], { cwd, encoding: 'utf8' });
  assert.equal(unavailable.status, 1);
  assert.match(unavailable.stderr, /known full SHA/);
  assert.doesNotMatch(unavailable.stdout, /package-smoke/);
});

test('pre-push scan catches private content removed before a merge and redacts matches', t => {
  const { cwd, git, write, base } = fixture(t);
  const scan = () => spawnSync(process.execPath,
    [resolve('scripts/check-outgoing.mjs'), base, git('rev-parse', 'HEAD')], { cwd, encoding: 'utf8' });
  git('checkout', '-b', 'side');
  const secret = 'ghp_' + 'a'.repeat(24);
  write('notes.txt', secret);
  git('add', '.'); git('commit', '-m', secret);
  git('rm', 'notes.txt'); git('commit', '-m', 'remove notes');
  git('checkout', 'develop');
  write('README.md', 'updated\n'); git('add', '.'); git('commit', '-m', 'docs');
  assert.equal(scan().status, 0);
  git('merge', '--no-ff', 'side', '-m', 'merge');
  const result = scan();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /notes\.txt/);
  assert.match(result.stderr, /commit message/);
  assert(!result.stderr.includes(secret));
});

test('check selection deduplicates metadata, scope tests, and shared PWA builds', () => {
  const docs = verificationSteps({ scope: none, paths: ['README.md'] }, { extended: true });
  assert(docs.every(step => step.command !== 'pnpm'));
  assert(docs.some(step => step.id === 'scope-tests'));
  const steps = verificationSteps({ scope: full, base: 'a'.repeat(40), head: 'b'.repeat(40) }, { extended: true });
  assert.equal(new Set(steps.map(step => step.id)).size, steps.length);
  assert.equal(steps.filter(step => step.args[0] === 'web:build').length, 1);
  const build = steps.findIndex(step => step.args[0] === 'web:build');
  assert(build < steps.findIndex(step => step.args[0] === 'pkg:assemble'));
  assert(steps.some(step => step.args[0] === 'web:verify:built'));
  assert(!steps.some(step => step.id === 'scope-tests')); // Included by pkg:check.
  assert(!steps.some(step => step.args[0] === 'verify' || step.args[0] === 'web:verify'));
  assert.equal(steps.filter(step => step.args.includes('scripts/check-release.mjs') && !step.args.includes('--artifact')).length, 1);
  for (const id of ['package-assemble', 'package-release', 'package-smoke']) {
    const step = steps.find(step => step.id === id);
    assert.equal(step?.env?.PKG_PUBLISHABLE, '1', id);
    assert.equal(step?.env?.EXPECT_PUBLISHABLE, '1', id);
  }
});

test('type and tooling selection remain independent in local verification', () => {
  for (const [types, tooling] of [[true, false], [false, true], [false, false]]) {
    const steps = verificationSteps({ scope: { ...none, types, tooling, web: true }, paths: ['apps/web/src/app.ts'] }, { extended: true });
    assert.equal(steps.some(step => step.id === 'types'), types);
    assert.equal(steps.some(step => step.id === 'tooling'), tooling);
    assert.equal(steps.some(step => step.id === 'scope-tests'), !tooling);
    assert(steps.some(step => step.id === 'web-tests'));
  }
});

function verificationLog(t) {
  const messages = [];
  const report = message => {
    messages.push(message);
    if (message.startsWith('Logs: ')) t.after(() => rmSync(message.slice(6), { recursive: true, force: true }));
  };
  const logDirectory = () => messages.findLast(message => message.startsWith('Logs: ')).slice(6);
  return { messages, report, logDirectory };
}

const unexpectedStep = { id: 'unexpected', command: process.execPath, args: ['-e', 'require("node:fs").writeFileSync("unexpected", "ran")'] };

test('runner stops at failure, preserves private logs, and does not echo child output', async t => {
  const { cwd } = fixture(t);
  const { messages, report, logDirectory } = verificationLog(t);
  const steps = [
    { id: 'first', command: process.execPath, args: ['-e', 'console.log("child-output"); process.exit(7)'] },
    unexpectedStep,
  ];
  assert.equal(await runVerification(steps, { cwd, report }), 7);
  assert(!existsSync(join(cwd, 'unexpected')));
  assert(!messages.join('\n').includes('child-output'));
  const logs = logDirectory();
  assert.match(readFileSync(join(logs, 'first.log'), 'utf8'), /child-output/);
  assert.equal(statSync(join(logs, 'first.log')).mode & 0o777, 0o600);
  assert.equal(statSync(logs).mode & 0o777, 0o700);
});

test('runner passes publication flags to package commands and fails on missing executables', async t => {
  const { cwd } = fixture(t);
  const { report } = verificationLog(t);
  const packageEnv = verificationSteps({ scope: full }, { extended: true }).find(step => step.id === 'package-assemble').env;
  const probe = `require('node:fs').writeFileSync('flags', [process.env.PKG_PUBLISHABLE, process.env.EXPECT_PUBLISHABLE].join(','))`;
  assert.equal(await runVerification([{ id: 'package', command: process.execPath, env: packageEnv, args: ['-e', probe] }],
    { cwd, report, env: {} }), 0);
  assert.equal(readFileSync(join(cwd, 'flags'), 'utf8'), '1,1');
  assert.equal(await runVerification([{ id: 'missing', command: join(cwd, 'missing-executable'), args: [] }], { cwd, report }), 1);
});

test('CLI rejects unknown options without starting verification', () => {
  for (const args of [['--unknown'], ['--timeout-seconds', '0'], ['--timeout-seconds', 'NaN'], ['--timeout-seconds', '86401']]) {
    const result = spawnSync(process.execPath, [resolve('scripts/verify-local.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Usage:/);
    assert.equal(result.stdout, '');
  }
});

const hangingTree = `
  const { spawn } = require('node:child_process');
  const { writeFileSync } = require('node:fs');
  process.on('SIGTERM', () => process.exit(0));
  spawn(process.execPath, ['-e', \`
    process.on('SIGTERM', () => {});
    require('node:fs').writeFileSync('descendant.pid', String(process.pid));
    setInterval(() => {}, 1000);
  \`], { stdio: 'ignore' });
  writeFileSync('leader.pid', String(process.pid));
  setInterval(() => {}, 1000);
`;

async function waitUntil(predicate, timeoutMs = 4000) {
  const until = Date.now() + timeoutMs;
  while (!predicate()) {
    assert(Date.now() < until, 'process condition did not settle');
    await delay(20);
  }
}

function processRunning(pid) {
  try {
    // An orphan may briefly remain as an exited zombie until the host reaps it.
    if (process.platform === 'linux' && /\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))) return false;
    process.kill(pid, 0); return true;
  } catch (error) { if (['ESRCH', 'ENOENT'].includes(error.code)) return false; throw error; }
}

function treeFixture(t) {
  return fixture(t, cwd => {
    const pidFile = join(cwd, 'leader.pid');
    if (existsSync(pidFile)) {
      try { process.kill(-Number(readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch {}
    }
  });
}

for (const [signal, expected] of [['SIGINT', 130], ['SIGTERM', 143], ['timeout', 124]]) {
  test(`CLI ${signal} cleans up the active process group and returns ${expected}`,
    { skip: process.platform === 'win32', timeout: 12000 }, async t => {
      const { cwd, write } = treeFixture(t);
      // Use the actual CLI signal wiring with a hermetic plan, avoiding network and real checks.
      write('scripts/verify-local.mjs', readFileSync(resolve('scripts/verify-local.mjs'), 'utf8'));
      write('.nvmrc', `${process.versions.node}\n`);
      const steps = [
        { id: 'hung', command: process.execPath, args: ['-e', hangingTree] },
        unexpectedStep,
      ];
      write('scripts/lib/local-verification.mjs', `
        export { runVerification, requireVerificationNode } from ${JSON.stringify(pathToFileURL(resolve('scripts/lib/local-verification.mjs')).href)};
        export const localScope = () => ({ scope: {} });
        export const verificationSteps = () => ${JSON.stringify(steps)};
      `);
      const child = spawn(process.execPath,
        ['scripts/verify-local.mjs', ...(signal === 'timeout' ? ['--timeout-seconds', '1'] : [])],
        { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
      t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.resume();
      const completed = new Promise(resolve => child.on('close', resolve));
      await waitUntil(() => existsSync(join(cwd, 'descendant.pid')));
      const descendant = Number(readFileSync(join(cwd, 'descendant.pid'), 'utf8'));
      if (signal !== 'timeout') child.kill(signal);
      assert.equal(await completed, expected);
      assert(!existsSync(join(cwd, 'unexpected')));
      await waitUntil(() => !processRunning(descendant));
      assert.match(output, signal === 'timeout' ? /TIMEOUT hung/ : /CANCELLED hung/);
      const logs = output.split('\n').find(line => line.startsWith('Logs: '))?.slice(6);
      if (logs) rmSync(logs, { recursive: true, force: true });
    });
}

test('an already cancelled run starts no checks', async t => {
  const { cwd } = fixture(t);
  const { report } = verificationLog(t);
  assert.equal(await runVerification([unexpectedStep], { cwd, signal: AbortSignal.abort('SIGTERM'), report }), 143);
  assert(!existsSync(join(cwd, 'unexpected')));
});

function retryFixture(t) {
  const f = fixture(t);
  f.write('.gitignore', 'build/\nnode_modules/\n.env\n');
  f.git('add', '.'); f.git('commit', '-m', 'ignore outputs');
  const context = localScope(f.cwd, f.git('rev-parse', 'HEAD'));
  const { messages, report, logDirectory } = verificationLog(t);
  // Only a child that actually runs can record its invocation. Keep it outside the source inputs.
  const step = (id, code = '') => ({ id, command: process.execPath, args: ['-e',
    `require('node:fs').appendFileSync('build/runs', process.argv[1] + '\\n'); ${code}`, id] });
  const steps = [step('source')];
  const options = { cwd: f.cwd, context, report, env: { PATH: process.env.PATH } };
  const run = async ({ resume, status = 0 } = {}) => {
    messages.length = 0;
    f.write('build/runs', '');
    assert.equal(await runVerification(steps, { ...options, resume }), status);
    return readFileSync(join(f.cwd, 'build/runs'), 'utf8').split('\n').filter(Boolean);
  };
  const start = async () => {
    assert.deepEqual(await run(), ['source']);
    return logDirectory();
  };
  return { ...f, step, steps, options, run, start, logDirectory, messages };
}

test('resume reuses passed source checks but retries failures and recreates artifacts', async t => {
  const f = retryFixture(t);
  f.steps.push(f.step('web-build'), f.step('web-tests'), f.step('package-assemble'), f.step('package-smoke', `
    const fs = require('node:fs');
    if (!fs.existsSync('build/retry')) { fs.writeFileSync('build/retry', '1'); process.exit(7); }
  `));
  const artifacts = ['web-build', 'web-tests', 'package-assemble', 'package-smoke'];
  assert.deepEqual(await f.run({ status: 7 }), ['source', ...artifacts]);
  assert.deepEqual(await f.run({ resume: f.logDirectory() }), artifacts);
  assert(f.messages.includes('REUSE source'));
  assert(f.messages.includes('RUN web-build'));
});

for (const change of ['source', 'staged', 'untracked', 'base', 'head', 'ignored-env', 'command']) {
  test(`resume invalidates prior successes after changed ${change}`, async t => {
    const f = retryFixture(t);
    const resume = await f.start();
    if (change === 'source') f.write('README.md', 'edit\n');
    if (change === 'staged') { f.write('README.md', 'staged'); f.git('add', '.'); f.write('README.md', 'base\n'); }
    if (change === 'untracked') f.write('new.txt', 'new');
    if (change === 'base') f.options.context = { ...f.options.context, base: 'a'.repeat(40) };
    if (change === 'head') f.git('commit', '--allow-empty', '-m', 'new head');
    if (change === 'ignored-env') f.write('.env', 'TOKEN=secret-value');
    if (change === 'command') f.steps[0] = f.step('source', 'void 0');
    assert.deepEqual(await f.run({ resume }), ['source']);
    if (change === 'ignored-env') assert(!readFileSync(join(f.logDirectory(), 'evidence.json'), 'utf8').includes('secret-value'));
  });
}

test('missing or corrupt evidence runs fresh and in-run edits invalidate success', async t => {
  const f = retryFixture(t);
  const resume = join(f.cwd, 'build');
  assert.deepEqual(await f.run({ resume }), ['source']);
  for (const receipt of ['not-json', JSON.stringify({ version: 1, passed: 'source' })]) {
    f.write('build/evidence.json', receipt);
    assert.deepEqual(await f.run({ resume }), ['source']);
  }

  f.steps.push(f.step('edit', `require('node:fs').writeFileSync('README.md', 'edited')`));
  assert.deepEqual(await f.run({ status: 1 }), ['source', 'edit']);
  // Even after restoring the original inputs, the interrupted run cannot certify them.
  f.write('README.md', 'base\n');
  assert.deepEqual(await f.run({ resume: f.logDirectory(), status: 1 }), ['source', 'edit']);
});

test('resume ignores shell bookkeeping and reruns checks when the environment changes', async t => {
  const f = retryFixture(t);
  Object.assign(f.options.env, { CODEX_TOOL_CALL_ID: 'first', _: 'first-command', SHLVL: '1', CHECK_INPUT: 'original' });
  const resume = await f.start();
  Object.assign(f.options.env, { CODEX_TOOL_CALL_ID: 'second', _: 'second-command', SHLVL: '2' });
  assert.deepEqual(await f.run({ resume }), []);
  f.options.env.CHECK_INPUT = 'secret-value';
  assert.deepEqual(await f.run({ resume }), ['source']);
  assert(!readFileSync(join(f.logDirectory(), 'evidence.json'), 'utf8').includes('secret-value'));
});

test('workspace dependency links do not fingerprint generated workspace output', async t => {
  const f = retryFixture(t);
  f.write('apps/example/package.json', '{"name":"example"}');
  f.write('apps/example/source.js', 'original');
  f.write('node_modules/.keep', '');
  symlinkSync(join(f.cwd, 'apps/example'), join(f.cwd, 'node_modules/example'));
  const resume = await f.start();
  f.write('apps/example/build/generated.js', 'generated');
  assert.deepEqual(await f.run({ resume }), []);
  f.write('apps/example/source.js', 'modified');
  assert.deepEqual(await f.run({ resume }), ['source']);
});

test('resume ignores hardlink churn and reruns checks when dependency bytes change', async t => {
  const f = retryFixture(t);
  f.write('node_modules/dependency.js', 'unchanged');
  const resume = await f.start();
  linkSync(join(f.cwd, 'node_modules/dependency.js'), join(f.cwd, 'build/another-install'));
  rmSync(join(f.cwd, 'build/another-install'));
  assert.deepEqual(await f.run({ resume }), []);
  f.write('node_modules/dependency.js', 'different');
  assert.deepEqual(await f.run({ resume }), ['source']);
});
