import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectDecisions } from '../lib/decisions.mjs';

const review = '[2026-02-01](https://github.com/incipienstation/palmagent/pull/12#pullrequestreview-34)';
const approval = `\n- Approved by: @reviewer\n- Approval: ${review}`;
const closure = `\n- Closed by: @reviewer\n- Closure: ${review}`;
const repository = 'https://github.com/incipienstation/palmagent';
const squash = 'a'.repeat(40);
const snapshot = 'b'.repeat(40);
const adopted = `
- Adopted via: [#12](${repository}/pull/12) on [2026-02-01](${repository}/commit/${squash})
- Implementation review: [The queue saves the job before acknowledging](${repository}/blob/${snapshot}/src/queue.ts)`;
const refs = `
## References

- Implementation PRs: [#12](https://github.com/incipienstation/palmagent/pull/12)
- Tests: [Regression](../../tests/check.test.mjs)`;

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-adr-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'docs/decisions');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'tests'));
  writeFileSync(join(root, 'tests/check.test.mjs'), '');
  const header = '## Index\n\n| Record | Status | Date |\n| --- | --- | --- |\n';
  const row = (id, status) => `| [${id}. Choice](${id}-choice.md) | ${status} | 2026-01-31 |\n`;
  return {
    root, dir, header, row,
    check(records, options = {}) {
      let index = header;
      for (const [id, status, extra = '', stage = 'Implemented'] of records) {
        index += row(id, status);
        writeFileSync(join(dir, id + '-choice.md'), `# ${id}. Choice

- Date: 2026-01-31
- Status: ${status}
- Implementation: ${stage}${extra}

## Decision

Keep the choice.`);
      }
      writeFileSync(join(dir, 'README.md'), index);
      return inspectDecisions(dir, { today: '2026-03-03', ...options });
    },
  };
}

test('proposal uses the guide template and refuses a duplicate without rewriting the index', t => {
  const { dir } = fixture(t);
  const root = join(dir, '../..');
  mkdirSync(join(root, 'scripts/lib'), { recursive: true });
  for (const file of ['decision.mjs', 'lib/decisions.mjs']) {
    copyFileSync(join(import.meta.dirname, '..', file), join(root, 'scripts', file));
  }
  const path = join(dir, 'README.md');
  const guide = readFileSync(join(import.meta.dirname, '../../docs/decisions/README.md'), 'utf8');
  const first = '| [0001. Initial](0001-example.md) | Proposed | 2026-01-31 |';
  writeFileSync(path, guide.replace(/^\| \[0001\.[\s\S]*?\n\n## /m, first + '\n\n## '));
  writeFileSync(join(dir, '0001-example.md'), '# 0001. Initial\n- Date: 2026-01-31\n- Status: Proposed\n- Implementation: Planned\n');
  const create = () => spawnSync(process.execPath, ['scripts/decision.mjs', 'propose', 'second', '--title', 'New choice',
    '--date', '2026-02-01'], { cwd: root, encoding: 'utf8' });
  const result = create();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(inspectDecisions(dir).errors, []);
  const created = readFileSync(path, 'utf8');
  assert.match(created, /\[0002\. New choice\]\(0002-second.md\) \| Proposed \| 2026-02-01/);
  assert.equal(create().status, 1);
  assert.equal(readFileSync(path, 'utf8'), created);
});

test('renumbering, duplicate records and stale index entries fail even when links resolve', t => {
  const { dir, check, row, header } = fixture(t);
  const { errors } = check([['0001', 'Proposed']], { baseIndex: header + row('0002', 'Proposed') });
  assert.match(errors.join(), /cannot remove ADR 0002/);
  writeFileSync(join(dir, '0001-extra.md'), '# 0002. Extra\n- Status: Proposed\n- Date: 2026-01-31\n- Implementation: Planned');
  writeFileSync(join(dir, 'README.md'), header + row('0001', 'Accepted') + row('0001', 'Accepted'));
  const findings = inspectDecisions(dir, { today: '2026-03-03' }).errors.join();
  assert.match(findings, /duplicate ADR/);
  assert.match(findings, /numbered title/);
  assert.match(findings, /index must list/);
});

test('bare links cannot authorize acceptance or erase a prior decision', t => {
  const { check, header, row } = fixture(t);
  for (const extra of [refs, approval.replace('@reviewer', ''), approval.replace('#pullrequestreview-34', ''), '\n## Example' + approval]) {
    assert.match(check([['0001', 'Accepted', extra]]).errors.join(), /Approval requires|adoption requires/);
  }
  const baseIndex = header + row('0001', 'Accepted');
  assert.deepEqual(check([['0001', 'Accepted', approval, 'Planned']]).errors, []);
  assert.match(check([['0001', 'Proposed', refs]], { baseIndex }).errors.join(), /invalid status transition/);
  assert.deepEqual(check([['0001', 'Deprecated', approval + closure]], { baseIndex }).errors, []);
  assert.match(check([['0001', 'Deprecated', closure]]).errors.join(), /adoption requires/);
  assert.match(check([['0001', 'Withdrawn']], { baseIndex }).errors.join(), /Closure requires.*invalid status transition/);
  assert.deepEqual(check([['0001', 'Withdrawn', closure]], { baseIndex: header + row('0001', 'Proposed') }).errors, []);
});

test('implementation adoption requires the reviewed scope and a matching merged implementation PR', t => {
  const { check, header, row } = fixture(t);
  const baseIndex = header + row('0001', 'Proposed');
  const inspect = (extra, stage, status = 'Accepted') => check([['0001', status, extra, stage]], { baseIndex });
  const valid = adopted + refs;
  assert.deepEqual(inspect(valid).errors, []);
  assert.deepEqual(inspect(valid).records[0].warnings, []);
  for (const stage of ['Partial', 'Planned', 'Deferred']) assert.match(inspect(valid, stage).errors.join(), /Implemented/);
  for (const invalid of [
    adopted, adopted + refs.replaceAll('12', '13'), valid.replace('/pull/12', '/pull/13'),
    valid.replace('/commit/', '/tree/'), valid.replace('2026-02-01', '2026-01-30'),
    valid.replace('2026-02-01', '2026-03-04'), valid.replace(snapshot, 'develop'),
    valid.replace(/- Implementation review:.*/, ''), approval + valid,
  ]) assert.ok(inspect(invalid).errors.length, invalid);
  assert.ok(inspect(valid, 'Implemented', 'Proposed').errors.length);
  assert.ok(inspect(adopted + closure + refs, 'Implemented', 'Withdrawn').errors.length);
  const retired = extra => check([['0001', 'Deprecated', adopted + extra + refs]]);
  assert.deepEqual(retired(closure).errors, []);
  assert.match(retired(closure.replace('2026-02-01', '2026-01-31')).errors.join(), /closure precedes/);
});

test('a retrospective replacement requires evidence of both implementations in order', t => {
  const { check, header, row } = fixture(t);
  const baseIndex = header + row('0001', 'Proposed') + row('0002', 'Proposed');
  const pair = (old, current) => check([
    ['0001', 'Superseded', old + '\n- Superseded by: [0002](0002-choice.md)' + refs],
    ['0002', 'Accepted', current + '\n- Supersedes: [0001](0001-choice.md)' + refs.replaceAll('12', '13')],
  ], { baseIndex });
  const replacement = adopted.replaceAll('12', '13').replace(squash, snapshot).replace('02-01', '02-02');
  assert.deepEqual(pair(adopted, replacement).errors, []);
  assert.match(pair(approval, replacement).errors.join(), /invalid status transition/);
  assert.match(pair(adopted, approval).errors.join(), /invalid status transition/);
  assert.match(pair(adopted, replacement.replace(snapshot, squash)).errors.join(), /invalid status transition/);
  assert.match(pair(adopted, replacement.replace('02-02', '01-31')).errors.join(), /invalid status transition/);
});

test('CI checks the PR, date and reviewed file against the base, excluding later commits', t => {
  const { root, check } = fixture(t);
  const env = { ...process.env, GITHUB_BASE_REF: 'develop', GIT_COMMITTER_DATE: '2026-02-02T01:00:00+09:00' };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { cwd: root, encoding: 'utf8', env }).trim();
  git('init', '-q');
  mkdirSync(join(root, 'scripts/lib'), { recursive: true });
  for (const file of ['check-decisions.mjs', 'lib/decisions.mjs']) {
    copyFileSync(join(import.meta.dirname, '..', file), join(root, 'scripts', file));
  }
  check([['0001', 'Proposed']]);
  git('add', '.');
  git('commit', '-qm', 'Implement the queue (#12)');
  const base = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-qm', 'On the PR branch (#13)');
  const head = git('rev-parse', 'HEAD');
  const run = (fields, ...args) => {
    check([['0001', 'Accepted', fields]]);
    return spawnSync(process.execPath, ['scripts/check-decisions.mjs', ...args], { cwd: root, encoding: 'utf8', env });
  };
  const valid = (adopted + refs).replace(squash, base).replace(snapshot, base).replace('src/queue.ts', 'tests/check.test.mjs');
  const ci = fields => run(fields, '--base', base);
  const passing = ci(valid);
  assert.equal(passing.status, 0, passing.stderr);
  for (const invalid of [valid.replaceAll('#12', '#13').replaceAll('pull/12', 'pull/13'),
    valid.replace('2026-02-01', '2026-02-02'), valid.replace('/blob/' + base, '/blob/' + head),
    valid.replace('tests/check.test.mjs', 'tests/gone.test.mjs')]) {
    const result = ci(invalid);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /cannot verify/);
  }
  const audit = run(valid.replace('/commit/' + base, '/commit/' + squash), '--audit');
  assert.equal(audit.status, 0);
  assert.match(audit.stdout, /Evidence gaps[\s\S]*cannot verify #12/);
  // The weekly job runs with stale or unrelated HEAD and cannot modify refs or the checkout.
  git('update-ref', 'refs/heads/develop', base);
  git('update-ref', 'refs/remotes/origin/develop', head);
  rmSync(join(root, 'tests/check.test.mjs'));
  const pinned = run(valid, '--weekly');
  assert.equal(pinned.status, 0, pinned.stderr);
  assert.match(pinned.stdout, new RegExp(`ADR audit ${head} \\| 1 proposed`));
  assert.equal(git('rev-parse', 'develop'), base);
  assert.equal(git('rev-parse', 'HEAD'), head);
});

test('replacements need reciprocal, chronological links through the entire approved chain', t => {
  const { check } = fixture(t);
  const from = id => `\n- Supersedes: [${id}](${id}-choice.md)`;
  const to = id => `\n- Superseded by: [${id}](${id}-choice.md)`;
  const first = ['0001', 'Superseded', approval + to('0002')];
  const middle = ['0002', 'Superseded', approval + from('0001') + to('0003')];
  const last = ['0003', 'Accepted', approval + from('0002')];
  assert.deepEqual(check([first, middle, last]).errors, []);
  for (const replacement of [
    ['0003', 'Proposed', from('0002')],
    ['0003', 'Accepted', approval],
    ['0003', 'Accepted', approval + from('0002').replace('choice.md', 'other.md')],
    ['0003', 'Superseded', approval + from('0002') + to('9999')],
  ]) assert.match(check([first, middle, replacement]).errors.join(), /invalid or unpaired/);
  const cycle = [first, middle, last].map(([id, , extra], i) =>
    [id, 'Superseded', extra + [from('0003'), '', to('0001')][i]]);
  assert.match(check(cycle).errors.join(), /invalid or unpaired/);
});

test('review age uses UTC days and a real review, with evidence gaps kept advisory', t => {
  const { check } = fixture(t);
  const proposed = ['0001', 'Proposed', `\n- Reviewed: ${review}` + refs];
  const missing = ['0002', 'Accepted', approval + refs.replace('check.test.mjs', 'gone.test.mjs').replace('/pull/12', '/pull/99')];
  const { records, errors } = check([proposed, missing], { today: '2026-03-02' });
  assert.deepEqual(errors, []);
  assert.deepEqual(records[0].warnings, ['implementation recorded while still Proposed']);
  assert.deepEqual(records[1].warnings, ['missing implementation PR', 'missing test evidence']);
  assert.match(check([proposed, missing]).records[0].warnings.join(), /30 days/);
  assert.match(check([['0001', 'Proposed', refs], missing], { today: '2026-03-02' }).records[0].warnings.join(), /30 days/);
  assert.match(check([['0001', 'Proposed', '\n- Reviewed: 2026-04-01'], missing]).errors.join(), /Reviewed requires/);
});
