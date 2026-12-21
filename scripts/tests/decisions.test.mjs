import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectDecisions } from '../lib/decisions.mjs';

const review = '[2026-02-01](https://github.com/incipienstation/palmagent/pull/12#pullrequestreview-34)';
const approval = `\n- Approved by: @reviewer\n- Approval: ${review}`;
const closure = `\n- Closed by: @reviewer\n- Closure: ${review}`;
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
    dir, header, row,
    check(records, options = {}) {
      let index = header;
      for (const [id, status, extra = ''] of records) {
        index += row(id, status);
        writeFileSync(join(dir, id + '-choice.md'), `# ${id}. Choice

- Date: 2026-01-31
- Status: ${status}
- Implementation: Implemented${extra}

## Decision

Keep the choice.`);
      }
      writeFileSync(join(dir, 'README.md'), index);
      return inspectDecisions(dir, { today: '2026-03-03', ...options });
    },
  };
}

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

test('implementation and test links cannot authorize acceptance or erase a prior decision', t => {
  const { check, header, row } = fixture(t);
  for (const extra of [refs, approval.replace('@reviewer', ''), approval.replace('#pullrequestreview-34', ''), '\n## Example' + approval]) {
    assert.match(check([['0001', 'Accepted', extra]]).errors.join(), /Approval requires/);
  }
  const baseIndex = header + row('0001', 'Accepted');
  assert.match(check([['0001', 'Proposed', refs]], { baseIndex }).errors.join(), /invalid status transition/);
  assert.deepEqual(check([['0001', 'Deprecated', approval + closure]], { baseIndex }).errors, []);
  assert.match(check([['0001', 'Deprecated', closure]]).errors.join(), /Approval requires/);
  assert.match(check([['0001', 'Withdrawn']], { baseIndex }).errors.join(), /Closure requires.*invalid status transition/);
  assert.deepEqual(check([['0001', 'Withdrawn', closure]], { baseIndex: header + row('0001', 'Proposed') }).errors, []);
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
