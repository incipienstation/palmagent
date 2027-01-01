#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { localScope, requireVerificationNode, runVerification, verificationSteps } from './lib/local-verification.mjs';
import { leakLines } from './lib/source-leaks.mjs';
import { command, operationInProgress, reportFailure } from './lib/task-command.mjs';

const usage = `Usage: node scripts/task.mjs
  start <slug> | start --managed
  pr --title <title> --body-file <path> [--draft] [--branch feature/<slug>] [--base <sha>] [--adr]
  push <pr-number> [--base <sha>] [--adr]
Run start in the primary checkout or --managed in an assigned checkout. Run pr and push in the task.
For an agent/* checkout, supply --branch on creation. --base pins an already integrated develop commit.
--adr checks decisions even without record edits. PR creation and updates never enqueue a merge.`;
const git = (...args) => command('git', args);
const gh = (...args) => command('gh', ['pr', ...args]);
const branchName = () => git('branch', '--show-current');
const head = () => git('rev-parse', 'HEAD');
const slugPattern = /^[a-z0-9][a-z0-9._-]*$/;
const primary = () => realpathSync(git('worktree', 'list', '--porcelain', '-z').split('\0')[0].slice(9));

function start(slug, managed) {
  const root = primary();
  let target = process.cwd(), action = 'Reused';
  if (!managed) {
    if (target !== root || !slug || !slugPattern.test(slug) || slug.startsWith('preview-')) throw new Error(usage);
    const branch = `feature/${slug}`;
    git('check-ref-format', '--branch', branch);
    target = join(root, '.harness/worktrees', slug);
    const parent = join(root, '.harness/worktrees');
    if (existsSync(parent) && realpathSync(parent) !== parent) throw new Error('Expected a real task directory.');
    const registry = git('worktree', 'list', '--porcelain', '-z').split('\0\0');
    const entry = registry.find(row => row.split('\0')[0] === `worktree ${target}`);
    if (entry) {
      if (!entry.split('\0').includes(`branch refs/heads/${branch}`) || !existsSync(target) || realpathSync(target) !== target
          || command('git', ['-C', target, 'rev-parse', '--show-toplevel']) !== target) {
        throw new Error('Task path and registered branch do not match. Inspect the existing worktree.');
      }
    } else {
      if (existsSync(target) || git('branch', '--list', branch)) throw new Error('Task path or branch already exists outside this registration.');
      const { base, reason } = localScope(root, 'origin/develop', { extended: false });
      if (reason) throw new Error(reason);
      git('worktree', 'add', '-b', branch, target, base);
      action = 'Created';
    }
  } else if (target === root || slug) throw new Error(usage);

  // Compare actual guidance, including edits in either checkout. Never dump unchanged skill bodies.
  const paths = cwd => command('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
    'AGENTS.md', '.harness/skills'], { cwd }).split('\0').filter(Boolean);
  const files = new Set([...paths(root), ...paths(target)]);
  const read = path => existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  const changed = [...files].filter(file => read(join(root, file)) !== read(join(target, file)));
  console.log(`${action} ${target}`);
  if (changed.length) console.log(`Changed guidance: ${changed.join(', ')}`);
}

function checkClean(branch, expected) {
  if (branchName() !== branch || head() !== expected || git('status', '--porcelain', '--untracked-files=normal')
      || operationInProgress(process.cwd())) {
    throw new Error('Expected a clean, committed task branch with no operation in progress. Review changes and retry.');
  }
}

async function publish(number, { title, 'body-file': file, draft, branch, base: pin, adr }) {
  const cwd = process.cwd();
  requireVerificationNode(cwd);
  const local = branchName();
  if (cwd === primary() || (pin !== undefined && !/^[a-f0-9]{40}$/.test(pin))) throw new Error(usage);
  let body, pr;
  const fields = 'number,baseRefName,headRefName,headRefOid,isCrossRepository,state,url';
  if (number) {
    pr = JSON.parse(gh('view', number, '--json', fields));
    branch = pr.headRefName;
  } else {
    if (!title?.trim() || !file) throw new Error(usage);
    body = readFileSync(file, 'utf8');
    if (leakLines(title).length || leakLines(body).length) throw new Error('Review possible private content in PR title or body.');
    const template = readFileSync(join(import.meta.dirname, '../.github/pull_request_template.md'), 'utf8');
    const sections = body.replace(/<!--[\s\S]*?-->/g, '').split(/^## (.+)$/m);
    for (const [, name] of template.matchAll(/^## (.+)$/gm)) {
      const i = sections.findIndex((value, index) => index % 2 && value === name);
      if (i < 1 || !sections[i + 1]?.trim()) throw new Error(`Complete the PR template section "${name}".`);
    }
    branch ??= local;
  }
  if (!/^feature\/(?!preview-).+/.test(branch) || (branch !== local && !local.startsWith('agent/'))) throw new Error(usage);
  git('check-ref-format', '--branch', branch);
  if (!pin && /^feature\/(stable-|codex-support-)/.test(branch)) throw new Error('This preparation requires --base.');
  const before = head();
  checkClean(local, before);
  const ref = `refs/heads/${branch}`;
  const remote = git('ls-remote', '--heads', 'origin', ref).split(/\s/)[0];
  if (!number) {
    const open = JSON.parse(gh('list', '--head', branch, '--state', 'open', '--json', fields));
    if (open.length > 1) throw new Error('Multiple matching PRs. Inspect the task branch.');
    pr = open[0];
  }
  if (pr && (pr.state !== 'OPEN' || pr.isCrossRepository !== false || pr.baseRefName !== 'develop'
      || pr.headRefName !== branch || pr.headRefOid !== remote || (!number && remote !== before))) {
    throw new Error('PR or head changed. Review the existing PR and use push <pr-number> for an update.');
  }
  if (!pr && remote && remote !== before) throw new Error('Remote branch already exists at another commit.');
  const { base, reason } = localScope(cwd, 'origin/develop', { extended: false });
  if (reason) throw new Error(reason);
  checkClean(local, before);
  if (pin) {
    if (pin !== base || git('merge-base', pin, before) !== pin) throw new Error('Pinned base changed or missing from HEAD. Reverify the source.');
  } else if (!pr) {
    try { git('merge', '--no-edit', '--no-overwrite-ignore', base); }
    catch (error) { reportFailure(error, 'Inspect the task merge. Resolve conflicts and repeat affected verification before retrying.'); return; }
  }
  const verified = head();
  checkClean(local, verified);
  const files = git('diff', '--name-only', '-z', `${base}...${verified}`).split('\0').filter(Boolean);
  if (!files.length) throw new Error('No task changes against develop.');
  const records = files.filter(file => file.startsWith('docs/decisions/'));
  const steps = verificationSteps({ base, head: verified }, { adr: adr || (records.length ? records : false) });
  const status = await runVerification(steps, { cwd, compact: true });
  if (status) { process.exitCode = status; return; }
  checkClean(local, verified);
  if (remote !== verified) git('push', 'origin', `${verified}:${ref}`);
  const url = pr?.url ?? command('gh', ['pr', 'create', '--base', 'develop', '--head', branch, '--title', title,
    '--body-file', '-', ...(draft ? ['--draft'] : [])], { input: body });
  console.log(`${url} ${verified}${pin ? ` base ${pin}` : ''}`);
}

try {
  const [action, ...args] = process.argv.slice(2);
  if (action === '--help') { console.log(usage); process.exit(0); }
  const string = { type: 'string' }, flag = { type: 'boolean' };
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: action === 'start'
    ? { managed: flag }
    : { base: string, adr: flag, ...(action === 'pr' && { title: string, 'body-file': string, branch: string, draft: flag }) },
  });
  if (process.cwd() !== git('rev-parse', '--show-toplevel') || positionals.length > 1) throw new Error(usage);
  if (action === 'start') start(positionals[0], values.managed);
  else if (action === 'pr' && !positionals.length) await publish(undefined, values);
  else if (action === 'push' && /^[1-9]\d*$/.test(positionals[0])) await publish(positionals[0], values);
  else throw new Error(usage);
} catch (error) { reportFailure(error); }
