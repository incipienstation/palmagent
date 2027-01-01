#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectDecisions } from './lib/decisions.mjs';

const { values: { base, audit: localAudit, weekly, recent, help } } = parseArgs({ options: {
  base: { type: 'string' }, audit: { type: 'boolean' }, weekly: { type: 'boolean' },
  recent: { type: 'string' }, help: { type: 'boolean' },
} });
const root = join(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe', encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const index = 'docs/decisions/README.md';
const usage = 'Usage: node scripts/check-decisions.mjs [--base <sha> | --audit | --weekly | --recent <snapshot-sha>]';
if (help) { console.log(usage); process.exit(0); }
if ([base, localAudit, weekly, recent].filter(v => v !== undefined).length > 1
    || [base, recent].some(v => v !== undefined && !/^[0-9a-f]{40}$/.test(v))) {
  console.error(usage);
  process.exit(2);
}
if (recent) {
  const { DISTRIBUTION } = await import('./lib/product.mjs');
  const releaseFiles = new Set([...DISTRIBUTION.versionedManifests, 'CHANGELOG.md']);
  const changes = git('log', '--first-parent', '--since=8.days.ago', '--no-renames', '--name-only',
    '--format=%x00%h %s', recent).split('\0').filter(Boolean);
  let preparations = 0;
  for (const change of changes) {
    const [subject, ...paths] = change.trim().split('\n').filter(Boolean);
    if (/^[a-f0-9]+ chore\(release\): prepare /.test(subject) && paths.includes('package.json')
        && paths.every(path => releaseFiles.has(path))) preparations++;
    else console.log(subject);
  }
  if (preparations) console.log(`${preparations} preparations changed only release files.`);
  if (!changes.length) console.log('No recent commits.');
  process.exit(0);
}

// Read records, test paths and adoption history from the same immutable tree, even in a dirty checkout.
function developSnapshot() {
  const refs = git('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/develop', 'refs/remotes/origin/develop');
  const get = name => refs.split('\n').find(line => line.startsWith(name + ' '))?.split(' ')[1];
  const local = get('refs/heads/develop'), remote = get('refs/remotes/origin/develop');
  if (!local && !remote) { console.error('No local develop history to audit.'); process.exit(1); }
  if (!remote) console.warn('No fetched develop ref. Local freshness is unknown.');
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') console.warn('Shallow history limits evidence.');
  if (!local || !remote || local === remote) return remote ?? local;
  let ancestor;
  try { ancestor = git('merge-base', local, remote).trim(); } catch { /* Report uncertain ancestry below. */ }
  if (ancestor === remote) {
    console.warn('Local develop is ahead. Its latest commits are unconfirmed on origin.');
    return local;
  }
  if (ancestor !== local) console.warn('Develop refs diverge or have incomplete history. Using fetched develop.');
  return remote;
}

function snapshotSource(sha) {
  const entries = git('ls-tree', '-z', `${sha}:docs/decisions`).split('\0').filter(Boolean).map(row => ({
    name: row.slice(row.indexOf('\t') + 1), isFile: () => row.startsWith('100'),
  }));
  const files = new Set(git('ls-tree', '-r', '-z', sha).split('\0').filter(row => row.startsWith('100'))
    .map(row => row.slice(row.indexOf('\t') + 1)));
  return { entries, read: file => git('show', `${sha}:docs/decisions/${file}`), hasTest: path => files.has(path) };
}

const audit = localAudit || weekly;
const snapshot = weekly ? developSnapshot() : undefined;
const baseIndex = base && git('ls-tree', base, '--', index) ? git('show', `${base}:${index}`) : undefined;
const { errors, records } = inspectDecisions(join(root, 'docs/decisions'), {
  baseIndex, source: snapshot && snapshotSource(snapshot),
});

const merges = new Map();
if (base || audit) {
  // A PR's own commits cannot establish adoption. Stable promotions bring
  // develop's decisions to main, whose first parent lacks those squashes.
  const tip = base && process.env.GITHUB_BASE_REF === 'main' ? 'refs/remotes/origin/develop' : base ?? snapshot ?? 'HEAD';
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
  console.log(`ADR audit ${snapshot ?? git('rev-parse', 'HEAD').trim()} | ${proposals.length} proposed`);
  for (const record of proposals) {
    console.log(`${record.title} (${record.implementation}, ${record.reviewed}) — ${record.question || 'Accept, revise or withdraw?'}`);
    const commits = record.prs.map(pr => `#${pr} ${merges.get(pr) ?? '(unverified)'}`);
    if (commits.length) console.log(`- Merges — ${commits.join(', ')}`);
    if (record.tests) console.log(`- Tests — ${record.tests}`);
    if (record.warnings.length) console.log(`- ${record.warnings.join(', ')}`);
  }
  const followUp = warnings.filter(record => record.status !== 'Proposed');
  if (followUp.length) console.log('\n## Evidence gaps');
  for (const record of followUp) console.log(`- ${record.id} — ${record.warnings.join(', ')}`);
}
