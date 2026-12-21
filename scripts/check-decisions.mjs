#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectDecisions } from './lib/decisions.mjs';

const { values: { base, audit } } = parseArgs({ options: { base: { type: 'string' }, audit: { type: 'boolean' } } });
const root = join(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const index = 'docs/decisions/README.md';
if (base !== undefined && !/^[0-9a-f]{40}$/.test(base)) throw new Error('Expected a full base commit SHA');
const baseIndex = base && git('ls-tree', base, '--', index) ? git('show', `${base}:${index}`) : undefined;
const { errors, records } = inspectDecisions(join(root, 'docs/decisions'), { baseIndex });

const merges = new Map();
if (base || audit) {
  // A PR's own commits cannot establish adoption. Stable promotions bring
  // develop's decisions to main, whose first parent lacks those squashes.
  const tip = base && process.env.GITHUB_BASE_REF === 'main' ? 'refs/remotes/origin/develop' : base ?? 'HEAD';
  const history = git('log', '--first-parent', '--format=%H %ct %s', tip);
  const commits = new Map();
  for (const [, sha, timestamp, title] of history.matchAll(/^([0-9a-f]{40}) (\d+) (.*)$/gm)) {
    const pr = /\(#(\d+)\)$/.exec(title)?.[1];
    if (pr) merges.set(pr, sha.slice(0, 8));
    commits.set(sha, { pr, date: new Date(Number(timestamp) * 1000).toISOString().slice(0, 10), rank: commits.size });
  }
  for (const record of records) {
    if (!record.adoption) continue;
    const { pr, sha, when, snapshot, path } = record.adoption;
    const merge = commits.get(sha);
    const review = commits.get(snapshot);
    const successor = records.find(other => other.predecessors.includes(`[${record.id}](${record.file})`));
    const replacement = commits.get(successor?.adoption?.sha);
    const gap = reason => base ? errors.push(`${record.file}: ${reason}`) : record.warnings.push(reason);
    if (merge?.pr !== pr || merge.date !== when) gap(`cannot verify #${pr} and its UTC merge date in develop history`);
    else if (!review || review.rank > merge.rank || git('ls-tree', '-r', '--name-only', snapshot, '--', path).trim() !== path) {
      gap(`cannot verify the reviewed file at or after #${pr}`);
    } else if (replacement && replacement.rank >= merge.rank) gap('replacement must follow the original implementation');
  }
}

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
