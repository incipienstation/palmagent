#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectDecisions } from './lib/decisions.mjs';

const { values: { base, audit } } = parseArgs({ options: { base: { type: 'string' }, audit: { type: 'boolean' } } });
const root = join(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const index = 'docs/decisions/README.md';
if (base !== undefined && !/^[0-9a-f]{40}$/.test(base)) throw new Error('Expected a full base commit SHA');
const baseIndex = base && git('ls-tree', base, '--', index) ? git('show', `${base}:${index}`) : undefined;
const { errors, records } = inspectDecisions(join(root, 'docs/decisions'), { baseIndex });

for (const error of errors) console.error(`ADR error: ${error}`);
const warnings = records.filter(record => record.warnings.length);
if (errors.length) process.exitCode = 1;
if (!audit) {
  for (const { file, warnings } of records) {
    if (!warnings.length) continue;
    const label = process.env.GITHUB_ACTIONS ? `::warning file=docs/decisions/${file}::` : 'Warning: ';
    console.log(`${label}${file}: ${warnings.join(', ')}`);
  }
  console.log(`${records.length} ADRs checked, ${errors.length} errors, ${warnings.length} records with warnings.`);
} else {
  // Local squash history supplies a commit for each linked implementation.
  // A missing match can also mean a shallow checkout. Never infer acceptance.
  const history = git('log', '--first-parent', '--format=%h %s');
  const merges = new Map([...history.matchAll(/^([0-9a-f]+) .*\(#(\d+)\)$/gm)].map(([, sha, pr]) => [pr, sha]));
  const proposals = records.filter(record => record.status === 'Proposed');
  console.log(`# ADR audit at ${git('rev-parse', 'HEAD').trim()}`);
  console.log(`\n## Maintainer decisions (${proposals.length})`);
  for (const record of proposals) {
    console.log(`\n### ${record.title}\n${record.question || 'Accept, revise or withdraw this proposal?'}`);
    console.log(`- ${record.implementation}. Last review or proposal date ${record.reviewed}.`);
    const commits = record.prs.map(pr => `#${pr} ${merges.get(pr) ?? '(unverified)'}`);
    console.log(`- Local merges — ${commits.join(', ') || 'missing'}`);
    console.log(`- Tests — ${record.tests || 'missing'}`);
    if (record.warnings.length) console.log(`- ${record.warnings.join(', ')}`);
  }
  const followUp = warnings.filter(record => record.status !== 'Proposed');
  if (followUp.length) console.log('\n## Evidence gaps');
  for (const record of followUp) console.log(`- ${record.id} — ${record.warnings.join(', ')}`);
}
