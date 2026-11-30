import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { syncSkills } from '../sync-skills.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'palmagent-skill-sync-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, value) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), value);
  };
  const skill = '---\nname: install\ndescription: Install a service.\n---\nRead [bootstrap](../.shared/bootstrap.md).\n';
  const reference = 'Use one exact published version.\n';
  write('skills/install/SKILL.md', skill);
  write('skills/.shared/bootstrap.md', reference);
  const targets = ['plugins/claude/skills', 'plugins/codex/plugins/palmagent/skills'];
  for (const base of targets) write(`${base}/install/agents/openai.yaml`, 'platform-specific\n');
  return { root, write, skill, reference, targets };
}

test('both installed layouts resolve the same shared reference without adding a skill', (t) => {
  const { root, targets, skill, reference } = fixture(t);
  const missing = syncSkills(root, { check: true });
  assert.deepEqual(missing.drift.sort(), targets.flatMap(base => [
    `${base}/install/SKILL.md`, `${base}/.shared/bootstrap.md`,
  ]).sort());
  for (const base of targets) assert.equal(existsSync(join(root, base, '.shared')), false);
  assert.deepEqual(syncSkills(root), { skillCount: 1, sharedCount: 1, drift: [] });
  for (const base of targets) {
    const directory = join(root, base, 'install');
    assert.equal(readFileSync(join(directory, 'SKILL.md'), 'utf8'), skill);
    assert.equal(readFileSync(resolve(directory, '../.shared/bootstrap.md'), 'utf8'), reference);
    assert.equal(existsSync(join(root, base, '.shared/SKILL.md')), false);
    assert.equal(readFileSync(join(directory, 'agents/openai.yaml'), 'utf8'), 'platform-specific\n');
  }
  assert.deepEqual(syncSkills(root, { check: true }).drift, []);
});

test('check reports drift without writing, then sync repairs and removes helpers', (t) => {
  const { root, targets, write, reference } = fixture(t);
  syncSkills(root);
  const helpers = targets.map(base => `${base}/.shared/bootstrap.md`);
  const obsolete = `${targets[0]}/.shared/obsolete.md`;
  write(helpers[0], 'outdated policy\n');
  rmSync(join(root, helpers[1]));
  write(obsolete, 'retired instructions\n');
  assert.deepEqual(syncSkills(root, { check: true }).drift.sort(), [...helpers, `${obsolete} (no canonical source)`].sort());
  assert.equal(readFileSync(join(root, helpers[0]), 'utf8'), 'outdated policy\n');
  assert.equal(existsSync(join(root, helpers[1])), false);
  assert.equal(existsSync(join(root, obsolete)), true);

  syncSkills(root);
  for (const path of helpers) assert.equal(readFileSync(join(root, path), 'utf8'), reference);
  assert.equal(existsSync(join(root, obsolete)), false);
});

test('removing the last canonical helper cleans both layouts and preserves platform files', (t) => {
  const { root, targets, write } = fixture(t);
  syncSkills(root);
  rmSync(join(root, 'skills/.shared/bootstrap.md'));
  const staleSkill = `${targets[0]}/old-skill/SKILL.md`;
  write(staleSkill, 'Old skill\n');
  const helpers = targets.map(base => `${base}/.shared/bootstrap.md`);
  const staleReport = `${staleSkill} (no canonical source)`;
  const expected = [...helpers.map(path => `${path} (no canonical source)`), staleReport];
  assert.deepEqual(syncSkills(root, { check: true }).drift.sort(), expected.sort());
  syncSkills(root);
  for (const path of helpers) assert.equal(existsSync(join(root, path)), false);
  for (const base of targets) assert.equal(readFileSync(join(root, base, 'install/agents/openai.yaml'), 'utf8'), 'platform-specific\n');
  assert.deepEqual(syncSkills(root, { check: true }).drift, [staleReport]);
});

test('shared files cannot accidentally become another discoverable skill', (t) => {
  const { root, write, targets } = fixture(t);
  write('skills/.shared/SKILL.md', 'unexpected skill');
  assert.throws(() => syncSkills(root), /supporting files only/);
  assert.equal(existsSync(join(root, targets[0], 'install/SKILL.md')), false);
});

test('runtime ingress contract is checked and copied into every standalone renderer layout', (t) => {
  const { root, write, targets } = fixture(t);
  const policy = JSON.stringify({ maxBodyBytes: 48_000_000 });
  write('packages/shared/src/ingress-policy.json', policy);
  assert.ok(syncSkills(root, { check: true }).drift.includes('skills/.shared/ingress-policy.json'));
  assert.equal(existsSync(join(root, 'skills/.shared/ingress-policy.json')), false);
  syncSkills(root);
  for (const base of ['skills', ...targets]) assert.equal(readFileSync(join(root, base, '.shared/ingress-policy.json'), 'utf8'), policy);
  assert.deepEqual(syncSkills(root, { check: true }).drift, []);
});
