import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { prepareCandidate, validateCandidate, candidateArtifact } from '../release-candidate.mjs';
import { packageFixture } from './package-fixture.mjs';
import { releaseFixture } from './release-fixture.mjs';
const repository = 'example/palmagent';

test('a package candidate binds bytes and notes before any tag exists', async (t) => {
  const version = '0.1.0';
  const f = releaseFixture(t, version), directory = join(f.root, 'bundle');
  const pkg = packageFixture(directory, { version, sourceCommit: f.source });
  const candidate = await prepareCandidate(f.root, directory, f.source, 42, repository);
  const options = { commit: f.source, runId: 42, repository, sha256: candidate.sha256 };
  assert.equal(f.git('tag', '--list'), '');
  assert.equal((await validateCandidate(f.root, directory, options)).version, version);
  await assert.rejects(() => validateCandidate(f.root, directory, { ...options, runId: 43 }), /producer differs/);
  const notesPath = join(directory, 'RELEASE_NOTES.md');
  const notes = readFileSync(notesPath);
  writeFileSync(notesPath, 'replacement notes');
  await assert.rejects(() => validateCandidate(f.root, directory, options), /notes mismatch/);
  writeFileSync(notesPath, notes);
  writeFileSync(pkg.path, 'replacement package');
  await assert.rejects(() => validateCandidate(f.root, directory, options), /checksum mismatch/);
});

test('recovery refuses foreign, untrusted, ambiguous, absent, or expired candidate storage', () => {
  const commit = 'a'.repeat(40), name = `palmagent-candidate-${commit}`;
  const run = { id: 1, repository: { full_name: repository }, path: '.github/workflows/release-candidate.yml', event: 'workflow_dispatch', head_branch: 'develop', head_sha: commit };
  const other = { name: `palmagent-candidate-${'b'.repeat(40)}`, expired: false };
  const adapters = { api: () => run, pages: () => [other, { name, expired: false }], reuse: true };
  assert.deepEqual(candidateArtifact(commit, 1, repository, adapters), { artifact: name, producer: '1', reuse: true });
  assert.throws(() => candidateArtifact(commit, 1, repository, { ...adapters, pages: () => [other] }), /unavailable/);
  assert.throws(() => candidateArtifact(commit, 1, repository, { ...adapters, pages: () => [{ name, expired: true }] }), /expired/);
  assert.throws(() => candidateArtifact(commit, 1, repository, { ...adapters, pages: () => [{ name }, { name }] }), /ambiguous/);
  for (const mutation of [{ head_branch: 'feature/other' }, { event: 'pull_request' }, { path: '.github/workflows/other.yml' }, { repository: { full_name: 'other/repo' } }]) {
    assert.throws(() => candidateArtifact(commit, 1, repository, { ...adapters, api: () => ({ ...run, ...mutation }) }));
  }
});
