import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { on, once } from 'node:events';
import test from 'node:test';
import { checkoutBusy, finishTask } from '../finish-task.mjs';

function fixture(t, { squash = false, queue = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-finish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const primary = join(root, 'primary'), remote = join(root, 'remote');
  mkdirSync(primary);
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test.invalid', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  git(primary, 'init', '-b', 'develop');
  writeFileSync(join(primary, '.gitignore'), '.harness/worktrees/\nbuild/\nnode_modules/\n');
  git(primary, 'add', '.'); git(primary, 'commit', '-m', 'base');
  const base = git(primary, 'rev-parse', 'HEAD');
  git(root, 'init', '--bare', remote); git(primary, 'remote', 'add', 'origin', remote);
  git(primary, 'push', 'origin', 'develop');
  const worktree = join(primary, '.harness/worktrees/task');
  git(primary, 'worktree', 'add', worktree, '-b', 'feature/task');
  writeFileSync(join(worktree, 'task.txt'), 'task');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-m', 'task');
  const local = git(worktree, 'rev-parse', 'HEAD');
  if (queue) {
    writeFileSync(join(primary, 'develop.txt'), 'upstream');
    git(primary, 'add', '.'); git(primary, 'commit', '-m', 'develop advanced');
    git(worktree, 'merge', '--no-edit', 'develop');
    if (queue === 'edited') {
      writeFileSync(join(worktree, 'task.txt'), 'unexpected queue changes');
      git(worktree, 'commit', '-a', '--amend', '--no-edit');
    }
    git(worktree, 'push', 'origin', 'HEAD:refs/pull/7/head');
  }
  const headRefOid = git(worktree, 'rev-parse', 'HEAD');
  if (squash) {
    git(primary, 'merge', '--squash', 'feature/task');
    git(primary, 'commit', '-m', 'squashed task');
  } else git(primary, 'merge', '--ff-only', 'feature/task');
  const merge = git(primary, 'rev-parse', 'HEAD');
  git(primary, 'push', 'origin', 'develop');
  // Simulate the primary checkout lagging behind the remote merge.
  git(primary, 'reset', '--hard', base);
  if (queue) git(worktree, 'reset', '--hard', local);
  const pr = { state: 'MERGED', baseRefName: 'develop', isCrossRepository: false, headRefName: 'feature/task', headRefOid, mergeCommit: { oid: merge } };
  const options = { cwd: primary, worktree, pr, busy: () => undefined };
  return { primary, worktree, git, options, base, merge, local };
}

test('primary-only mode preserves the task and cleanup accepts only the reproducible queue update', t => {
  const f = fixture(t, { squash: true, queue: true });
  f.options.pr.number = 7;
  finishTask({ ...f.options, primaryOnly: true, worktree: undefined, apply: true });
  assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.merge);
  assert.equal(f.git(f.worktree, 'rev-parse', 'HEAD'), f.local);
  assert(finishTask(f.options).some(line => line.startsWith('READY .harness')));
  assert.equal(f.git(f.worktree, 'rev-parse', 'HEAD'), f.local);
  const apply = () => finishTask({ ...f.options, apply: true });
  assert(apply().includes('REMOVED branch feature/task'));
  assert(!existsSync(f.worktree));
  assert(apply().includes('ABSENT branch feature/task'));
});

test('matching parents and squash do not authorize an edited merge tree', t => {
  const f = fixture(t, { squash: true, queue: 'edited' });
  f.options.pr.number = 7;
  const result = finishTask({ ...f.options, apply: true });
  assert(result.some(line => line.startsWith('RETAIN .harness')));
  assert.equal(f.git(f.worktree, 'rev-parse', 'HEAD'), f.local);
});

test('explicit dependency cleanup refuses unrelated ignored data and never removes a busy checkout', t => {
  const f = fixture(t, { squash: true });
  const deps = join(f.worktree, 'node_modules'), other = join(f.worktree, 'build');
  mkdirSync(deps);
  writeFileSync(join(deps, 'generated'), 'installed');
  const apply = options => finishTask({ ...f.options, apply: true, ...options });
  assert(apply().some(line => line.includes('ignored node_modules')));
  mkdirSync(other);
  writeFileSync(join(other, 'unknown'), 'keep');
  assert(apply({ removeNodeModules: true }).some(line => line.startsWith('RETAIN .harness')));
  assert(existsSync(deps));
  rmSync(other, { recursive: true });
  apply({ removeNodeModules: true, busy: () => 'active' });
  assert(existsSync(deps));
  assert(apply({ removeNodeModules: true }).includes('REMOVED branch feature/task'));
  assert(!existsSync(f.worktree));
});

test('preview preserves the squash head; apply fast-forwards and removes the worktree, branch and tracking configuration', t => {
  const f = fixture(t, { squash: true });
  f.git(f.primary, 'config', 'branch.feature/task.remote', 'origin');
  const preview = finishTask(f.options);
  assert(preview.includes('READY develop: fast-forward'));
  assert(preview.some(line => line.startsWith('READY .harness/worktrees/task:')));
  assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.base);
  assert.equal(f.git(f.worktree, 'rev-parse', 'HEAD'), f.options.pr.headRefOid);
  assert.equal(f.git(f.primary, 'config', '--get', 'branch.feature/task.remote'), 'origin');

  const reports = finishTask({ ...f.options, apply: true });
  assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.merge);
  assert(!existsSync(f.worktree));
  assert(reports.includes('REMOVED branch feature/task'));
  assert.throws(() => f.git(f.primary, 'show-ref', '--verify', 'refs/heads/feature/task'));
  assert.throws(() => f.git(f.primary, 'config', '--get', 'branch.feature/task.remote'));
});

test('retry after worktree removal preserves a moved or checked-out branch, then removes the verified head', t => {
  const f = fixture(t, { squash: true });
  f.git(f.primary, 'worktree', 'remove', f.worktree);
  f.git(f.primary, 'update-ref', 'refs/heads/feature/task', f.base);
  assert(finishTask({ ...f.options, apply: true }).some(line => line.startsWith('RETAIN branch')));
  assert.equal(f.git(f.primary, 'rev-parse', 'feature/task'), f.base);
  f.git(f.primary, 'update-ref', 'refs/heads/feature/task', f.options.pr.headRefOid);
  const other = join(f.primary, '.harness/worktrees/other');
  f.git(f.primary, 'worktree', 'add', other, 'feature/task');
  assert(finishTask({ ...f.options, apply: true }).some(line => line.includes('checked out')));
  assert.equal(f.git(f.primary, 'rev-parse', 'feature/task'), f.options.pr.headRefOid);
  f.git(f.primary, 'worktree', 'remove', other);
  finishTask(f.options);
  assert.equal(f.git(f.primary, 'rev-parse', 'feature/task'), f.options.pr.headRefOid);
  assert(finishTask({ ...f.options, apply: true }).includes('REMOVED branch feature/task'));
  assert.throws(() => f.git(f.primary, 'show-ref', '--verify', 'refs/heads/feature/task'));
});

for (const [reason, path] of [['tracked', 'task.txt'], ['untracked', 'private.txt'], ['ignored', 'build/private.txt']]) {
  test(`cleanup retains task with ${reason} changes and preserves their contents`, t => {
    const f = fixture(t);
    if (reason === 'ignored') mkdirSync(join(f.worktree, 'build'));
    const file = join(f.worktree, path);
    writeFileSync(file, 'keep');
    const reports = finishTask({ ...f.options, apply: true });
    assert.equal(readFileSync(file, 'utf8'), 'keep');
    assert.equal(f.git(f.primary, 'rev-parse', 'feature/task'), f.options.pr.headRefOid);
    assert(reports.some(line => line.startsWith('RETAIN .harness/worktrees/task:')));
  });
}

for (const reason of ['later-commit', 'operation']) {
  test(`cleanup retains task with ${reason}`, t => {
    const f = fixture(t);
    if (reason === 'later-commit') f.git(f.worktree, 'commit', '--allow-empty', '-m', 'later');
    else writeFileSync(f.git(f.worktree, 'rev-parse', '--git-path', 'MERGE_HEAD'), f.base);
    const head = f.git(f.worktree, 'rev-parse', 'HEAD');
    const reports = finishTask({ ...f.options, apply: true });
    assert.equal(f.git(f.worktree, 'rev-parse', 'HEAD'), head);
    assert(reports.some(line => line.startsWith('RETAIN .harness/worktrees/task:')));
  });
}

for (const reason of ['dirty', 'wrong-branch', 'diverged']) {
  test(`primary ${reason} does not prevent independent safe task cleanup`, t => {
    const f = fixture(t);
    if (reason === 'dirty') {
      writeFileSync(join(f.primary, 'private.txt'), 'keep');
      f.git(f.primary, 'config', 'status.showUntrackedFiles', 'no');
    }
    if (reason === 'wrong-branch') f.git(f.primary, 'switch', '-c', 'other');
    if (reason === 'diverged') f.git(f.primary, 'commit', '--allow-empty', '-m', 'local-only');
    const head = f.git(f.primary, 'rev-parse', 'HEAD');
    const reports = finishTask({ ...f.options, apply: true });
    assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), head);
    assert(reports.some(line => line.startsWith('RETAIN develop:')));
    assert(!existsSync(f.worktree));
  });
}

test('rejects primary, wrong PR, and invocation inside the target before mutation', t => {
  const f = fixture(t);
  for (const apply of [false, true]) {
    assert.throws(() => finishTask({ ...f.options, worktree: f.primary, apply }), /registered manual/);
    assert.throws(() => finishTask({ ...f.options, cwd: f.worktree, apply }), /outside/);
  }
  for (const patch of [{ state: 'OPEN' }, { baseRefName: 'main' }, { headRefName: 'feature/other' }, { isCrossRepository: true }]) {
    assert.throws(() => finishTask({ ...f.options, pr: { ...f.options.pr, ...patch }, apply: true }), /PR must/);
  }
  assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.base);
  assert(existsSync(f.worktree));
});

for (const mode of ['Codex tool host', 'reviewed passive PID']) {
  test(`${mode} cwd permits primary updates but file use and task deletion remain protected`, { skip: process.platform !== 'linux' }, async t => {
    const f = fixture(t);
    const child = spawn(process.execPath, ['-e', `
      process.stdin.once('data', path => {
        require('node:fs').openSync(path.toString(), 'r');
        console.log('opened');
      });
      console.log('ready');
      setInterval(() => {}, 1000);
    `], { ...(mode === 'Codex tool host' ? { argv0: '/opt/codex/bin/codex-code-mode-host' } : {}),
      cwd: f.primary, stdio: ['pipe', 'pipe', 'ignore'] });
    t.after(() => child.kill());
    await once(child.stdout, 'data');
    const passivePrimaryPids = mode === 'reviewed passive PID' ? [child.pid] : [];
    if (passivePrimaryPids.length) assert.match(checkoutBusy(f.primary, { primary: true }), /checkout cwd/);
    assert.match(checkoutBusy(f.primary, { passivePrimaryPids }), /process \d+ uses checkout/);
    assert(finishTask({ ...f.options, busy: checkoutBusy, passivePrimaryPids }).includes('READY develop: fast-forward'));

    const opened = once(child.stdout, 'data');
    child.stdin.end(join(f.primary, '.gitignore'));
    await opened;
    const reports = finishTask({ ...f.options, apply: true, busy: checkoutBusy, passivePrimaryPids });
    assert(reports.some(line => line.startsWith('RETAIN develop: process')));
    assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.base);
    assert(!existsSync(f.worktree));
    child.kill(); await once(child, 'close');
  });
}

test('reviewed passive PID retains repository argument references through relative paths and symlinks', { skip: process.platform !== 'linux' }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-arguments-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  mkdirSync(checkout);
  writeFileSync(join(checkout, 'source.txt'), 'source');
  const alias = join(root, 'source=alias');
  symlinkSync(join(checkout, 'source.txt'), alias);
  for (const argument of ['source.txt', `--input=${alias}`]) {
    const child = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000)', '--', argument],
      { cwd: checkout, stdio: ['ignore', 'pipe', 'ignore'] });
    t.after(() => child.kill());
    await once(child.stdout, 'data');
    assert.match(checkoutBusy(checkout, { primary: true, passivePrimaryPids: [child.pid] }), /arguments/);
    child.kill(); await once(child, 'close');
  }
});

test('an unrelated process title containing a whole command line is not a repository reference', { skip: process.platform !== 'linux' }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-process-title-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const child = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000)'], {
    argv0: `/opt/example/bin/tool --argument=${'x'.repeat(512)}`, cwd: tmpdir(), stdio: ['ignore', 'pipe', 'ignore'],
  });
  t.after(() => child.kill());
  await once(child.stdout, 'data');
  assert.equal(checkoutBusy(root), undefined);
  child.kill(); await once(child, 'close');
});

test('active task cwd and open files retain the task while develop advances', { skip: process.platform !== 'linux' }, async t => {
  const f = fixture(t);
  const child = spawn(process.execPath, ['-e', `
    process.on('message', () => {
      require('node:fs').openSync('task.txt', 'r');
      process.chdir(require('node:os').tmpdir());
      process.send('holding file');
    });
    process.send('ready');
  `], { cwd: f.worktree, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const messages = on(child, 'message', { close: ['close'] });
  const closed = once(child, 'close');
  t.after(async () => { child.kill(); await closed; });
  assert.equal((await messages.next()).value?.[0], 'ready');

  const apply = () => finishTask({ ...f.options, apply: true, busy: checkoutBusy });
  assert(apply().some(line => line.startsWith('RETAIN .harness/worktrees/task:')));
  assert(existsSync(f.worktree));
  assert.equal(f.git(f.primary, 'rev-parse', 'HEAD'), f.merge);

  // After chdir the open descriptor is the only reference to the task checkout.
  child.send('leave checkout');
  assert.equal((await messages.next()).value?.[0], 'holding file');
  const reports = apply();
  assert(reports.some(line => line.startsWith('RETAIN .harness/worktrees/task:')));
  assert(existsSync(f.worktree));
});
