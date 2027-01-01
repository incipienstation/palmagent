import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function fixture(t, handler) {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-task-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, PATH: root + ':' + process.env.PATH, TMPDIR: root,
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
  writeFileSync(join(root, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const reply = data => console.log(JSON.stringify(data));
fs.appendFileSync(process.env.TMPDIR + '/calls', args.join(' ') + '\\n');
${handler}`, { mode: 0o700 });
  const run = (cwd, file, ...args) => spawnSync(process.execPath, [join(import.meta.dirname, '..', file), ...args],
    { cwd, env, encoding: 'utf8' });
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe', encoding: 'utf8' }).trim();
  return { root, env, git, run };
}

test('start reuses edits, initial PR integrates develop before scanning, retries and updates preserve the verified ref', t => {
  const { root, git, run, env } = fixture(t, `
    const pr = process.env.PR && JSON.parse(process.env.PR);
    if (args[1] === 'list') reply(pr ? [pr] : []);
    else if (args[1] === 'view') reply(pr);
    else if (args[1] === 'create' && fs.readFileSync(0, 'utf8').includes('## Verification')) console.log('https://example.com/pull/7');
    else process.exit(1);
  `);
  const primary = join(root, 'primary'), target = join(primary, '.harness/worktrees/example');
  const task = (cwd, ...args) => run(cwd, 'task.mjs', ...args);
  git(root, 'init', '-b', 'develop', primary);
  git(root, 'init', '--bare', 'remote');
  git(primary, 'remote', 'add', 'origin', join(root, 'remote'));
  mkdirSync(join(primary, 'scripts/lib'), { recursive: true });
  for (const file of ['check-outgoing.mjs', 'lib/source-leaks.mjs']) {
    copyFileSync(join(import.meta.dirname, '..', file), join(primary, 'scripts', file));
  }
  writeFileSync(join(primary, '.gitignore'), '.harness/worktrees/\n');
  writeFileSync(join(primary, '.nvmrc'), process.versions.node);
  const commit = (cwd, message) => { git(cwd, 'add', '.'); git(cwd, 'commit', '-m', message); };
  commit(primary, 'base');
  git(primary, 'push', 'origin', 'develop');
  const base = git(primary, 'rev-parse', 'HEAD');
  const start = task(primary, 'start', 'example');
  assert.equal(start.stdout.trim(), 'Created ' + target, start.stderr);
  writeFileSync(join(target, 'AGENTS.md'), 'task notes');
  assert.match(task(primary, 'start', 'example').stdout, /Reused .*\nChanged guidance: AGENTS.md/);
  const file = join(root, 'body.md');
  const open = (...args) => task(target, 'pr', '--title', 'Task', '--body-file', file, ...args);
  writeFileSync(file, '## Summary\nWork\n## Decisions\n<!-- fill -->\n## Verification\nTests');
  assert.match(open().stderr, /Decisions/);
  writeFileSync(file, '## Summary\nWork\n## Decisions\nRoutine\n## Verification\nTests');
  assert.match(open().stderr, /clean/);
  commit(target, 'task');
  writeFileSync(join(primary, 'new'), 'upstream');
  commit(primary, 'advance');
  git(primary, 'push', 'origin', 'develop');
  assert.match(open('--base', base).stderr, /Pinned base/);
  const result = open();
  const verified = git(target, 'rev-parse', 'HEAD');
  assert.equal(result.stdout.trim(), `https://example.com/pull/7 ${verified}`, result.stderr);
  assert.equal(git(target, 'rev-parse', 'HEAD^2'), git(primary, 'rev-parse', 'HEAD'));
  const remoteHead = () => git(primary, 'ls-remote', 'origin', 'refs/heads/feature/example').split('\t')[0];
  assert.equal(remoteHead(), verified);
  env.PR = JSON.stringify({ state: 'OPEN', baseRefName: 'develop', headRefName: 'feature/example',
    headRefOid: verified, url: 'https://example.com/pull/7', isCrossRepository: false });
  assert.equal(open().stdout, result.stdout);
  assert.equal(readFileSync(join(root, 'calls'), 'utf8').match(/pr create/g).length, 1);
  writeFileSync(join(target, 'notes'), 'ghp_' + 'x'.repeat(24));
  commit(target, 'unsafe');
  const failure = task(target, 'push', '7');
  assert.equal(failure.status, 1);
  assert.match(failure.stdout, /^FAIL outgoing-content: .*\.log\n$/);
  assert.doesNotMatch(failure.stdout + failure.stderr, /ghp_/);
  assert.equal(remoteHead(), verified);
  writeFileSync(join(target, 'notes'), 'safe');
  git(target, 'commit', '-am', 'revised', '--amend');
  const update = task(target, 'push', '7');
  assert.equal(update.status, 0, update.stderr);
  assert.equal(remoteHead(), git(target, 'rev-parse', 'HEAD'));
});

test('queue confirms the PR after success and resumes only the matching run without another dispatch', t => {
  const { root, run, env } = fixture(t, `
    if (args[1].endsWith('/dispatches')) {
      const request = JSON.parse(fs.readFileSync(0, 'utf8'));
      if (request.ref !== 'develop' || request.inputs.head !== process.env.HEAD_SHA) process.exit(1);
      reply({workflow_run_id: 99, html_url: 'https://example.com/runs/99'});
    } else if (args[1].endsWith('/runs/99')) {
      const first = process.env.TMPDIR + '/initial-read';
      if (!fs.existsSync(first)) {
        fs.writeFileSync(first, '');
        reply({id: 99, status: 'queued', display_title: 'Merge into develop'});
      } else reply({id: 99, head_branch: 'develop', event: 'workflow_dispatch', path: '.github/workflows/merge-develop.yml',
        display_title: 'Merge PR 7 at ' + process.env.HEAD_SHA, status: 'completed',
        conclusion: process.env.RESULT, html_url: 'https://example.com/runs/99'});
    } else if (args[1].endsWith('/pulls/7')) {
      reply({merged: !process.env.UNMERGED, base: {ref:'develop'}, head: {sha: process.env.HEAD_SHA}, merge_commit_sha: 'b'.repeat(40)});
    } else process.exit(1);
  `);
  env.HEAD_SHA = 'a'.repeat(40);
  env.RESULT = 'success';
  const queue = (...args) => run(root, 'queue-develop.mjs', '7', ...args);
  const initial = queue(env.HEAD_SHA);
  assert.equal(initial.stdout, `Queued #7 https://example.com/runs/99\nMerged #7 ${'b'.repeat(40)}\n`, initial.stderr);
  const resume = (sha = env.HEAD_SHA) => queue(sha, '--resume', '99');
  assert.equal(resume().stdout, initial.stdout.split('\n').slice(1).join('\n'));
  assert.match(resume('c'.repeat(40)).stderr, /does not match/);
  env.UNMERGED = '1';
  assert.match(resume().stderr, /Cannot confirm/);
  env.RESULT = 'failure';
  const failed = resume();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /^Queue failure .*runs\/99\n$/);
  assert.equal(readFileSync(join(root, 'calls'), 'utf8').match(/dispatches/g).length, 1);
});
