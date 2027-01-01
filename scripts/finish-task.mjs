import { command, operationInProgress, reportFailure } from './lib/task-command.mjs';
import { existsSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const inside = (root, path) => path === root || path.startsWith(root + sep);
const run = (cwd, program, args) => command(program, args, { cwd });
const git = (cwd, ...args) => run(cwd, 'git', args);

// Accept only the queue's exact automatic merge of the task and the squash's parent.
function queueUpdate(primary, pr, local) {
  if (!/^[1-9]\d*$/.test(pr.number)) return false;
  const head = pr.headRefOid, merge = pr.mergeCommit.oid;
  try {
    git(primary, 'fetch', '--no-tags', '--no-write-fetch-head', 'origin', `refs/pull/${pr.number}/head`);
    const parent = git(primary, 'show', '-s', '--format=%P', merge);
    return /^[a-f0-9]{40}$/.test(parent)
      && git(primary, 'show', '-s', '--format=%P', head) === `${local} ${parent}`
      && git(primary, 'rev-parse', `${head}^{tree}`) === git(primary, 'rev-parse', `${merge}^{tree}`)
      && git(primary, 'merge-tree', '--write-tree', local, parent) === git(primary, 'rev-parse', `${head}^{tree}`);
  } catch { return false; }
}

// Linux inspection is conservative. On other hosts, retain resources for native/manual cleanup.
export function checkoutBusy(root, { primary = false, excluded = [], passivePrimaryPids = [] } = {}) {
  if (process.platform !== 'linux') return 'process inspection unavailable';
  for (const entry of readdirSync('/proc').filter(name => /^\d+$/.test(name))) {
    if (Number(entry) === process.pid) continue;
    try {
      const uses = path => inside(root, path.replace(/ \(deleted\)$/, ''))
        && !excluded.some(excludedPath => inside(excludedPath, path));
      const cwd = readlinkSync(`/proc/${entry}/cwd`);
      const command = readFileSync(`/proc/${entry}/cmdline`, 'utf8').split('\0');
      // Passive shells, agents and the Codex tool host may keep the primary cwd
      // between commands. File/argument/executable references still block updates.
      const passive = primary && (passivePrimaryPids.includes(Number(entry))
        || /(?:^|\/)(?:bash|zsh|sh|fish|codex|claude|codex-code-mode-host)$/.test(command[0] ?? ''));
      if (uses(cwd) && !passive) return `process ${entry} uses checkout cwd`;
      const argumentUsesCheckout = arg => {
        const value = arg.startsWith('-') && arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
        if (!value || value.startsWith('-')) return false;
        const path = resolve(cwd, value);
        if (!isAbsolute(value) && !existsSync(path)) return false;
        if (uses(path)) return true;
        try { return uses(realpathSync(path)); }
        catch (error) {
          if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG'].includes(error.code)) return false;
          if (['EACCES', 'EPERM'].includes(error.code)) return uses(cwd);
          throw error;
        }
      };
      const referenced = command.some(argumentUsesCheckout)
        || uses(readlinkSync(`/proc/${entry}/exe`))
        || readdirSync(`/proc/${entry}/fd`).some(fd => {
          try { return uses(readlinkSync(`/proc/${entry}/fd/${fd}`)); }
          catch (error) { if (error.code === 'ENOENT') return false; throw error; }
        });
      if (referenced) return `process ${entry} uses checkout files, executable, or arguments`;
    } catch (error) {
      // Protected system processes are not observable; the caller must release task sessions
      // before applying cleanup. Never infer that an inaccessible process belongs to this task.
      if (passivePrimaryPids.includes(Number(entry)) && ['EACCES', 'EPERM'].includes(error.code)) {
        return `cannot inspect reviewed process ${entry}`;
      }
      if (['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) continue;
      throw error;
    }
  }
  return undefined;
}

export function finishTask({ cwd, worktree, primaryOnly = false, pr, apply = false, removeNodeModules = false, busy = checkoutBusy, passivePrimaryPids = [] }) {
  if (Boolean(worktree) === primaryOnly || (primaryOnly && removeNodeModules)) throw new Error('Choose a manual worktree or primary-only cleanup.');
  const reports = [];
  const primary = realpathSync(git(cwd, 'worktree', 'list', '--porcelain').split('\n')[0].slice(9));
  const target = primaryOnly ? undefined : existsSync(worktree) ? realpathSync(worktree) : resolve(worktree);
  const registry = git(primary, 'worktree', 'list', '--porcelain').split('\n\n').map(block => {
    const lines = block.split('\n');
    return { path: lines.find(line => line.startsWith('worktree '))?.slice(9),
      branch: lines.find(line => line.startsWith('branch '))?.slice(7) };
  });
  const entry = registry.find(item => item.path === target);
  const branch = entry?.branch?.slice('refs/heads/'.length) ?? pr.headRefName;
  if (!primaryOnly && (target === primary || !inside(join(primary, '.harness/worktrees'), target)
      || (existsSync(target) && !entry) || (entry && !entry.branch?.startsWith('refs/heads/feature/'))
      || !branch?.startsWith('feature/'))) {
    throw new Error('Expected a registered manual feature worktree under .harness/worktrees.');
  }
  if (!primaryOnly && inside(target, realpathSync(cwd))) throw new Error('Run cleanup from outside the task worktree.');
  if (pr.state !== 'MERGED' || pr.baseRefName !== 'develop' || pr.isCrossRepository !== false
      || pr.headRefName !== branch || !/^[a-f0-9]{40}$/.test(pr.headRefOid ?? '')
      || !/^[a-f0-9]{40}$/.test(pr.mergeCommit?.oid ?? '')) {
    throw new Error('PR must be merged into develop from this repository and task branch.');
  }
  git(primary, 'fetch', '--no-tags', 'origin', 'refs/heads/develop:refs/remotes/origin/develop');
  git(primary, 'merge-base', '--is-ancestor', pr.mergeCommit.oid, 'origin/develop');

  const primaryBlock = () => {
    if (git(primary, 'branch', '--show-current') !== 'develop') return 'primary is not on develop';
    if (git(primary, 'status', '--porcelain', '--untracked-files=normal')) return 'primary has uncommitted files';
    if (operationInProgress(primary)) return 'primary has a Git operation in progress';
    const active = busy(primary, { primary: true, passivePrimaryPids,
      excluded: registry.filter(item => item.path !== primary).map(item => item.path) });
    if (active) return active;
    try { git(primary, 'merge-base', '--is-ancestor', 'HEAD', 'origin/develop'); }
    catch { return 'local develop has diverged'; }
  };
  const blocked = primaryBlock();
  if (blocked) reports.push(`RETAIN develop: ${blocked}`);
  else if (apply) {
    git(primary, 'merge', '--ff-only', '--no-overwrite-ignore', 'origin/develop');
    if (git(primary, 'branch', '--show-current') !== 'develop' || git(primary, 'status', '--porcelain', '--untracked-files=normal')
        || git(primary, 'rev-parse', 'HEAD') !== git(primary, 'rev-parse', 'origin/develop')) throw new Error('Develop verification failed');
    reports.push(`UPDATED develop: ${git(primary, 'rev-parse', 'HEAD')}`);
  } else reports.push('READY develop: fast-forward');

  if (primaryOnly) return reports;
  const label = relative(primary, target);
  const deps = ['node_modules/', 'apps/server/node_modules/', 'apps/web/node_modules/', 'packages/shared/node_modules/'];
  const taskBlock = allowDeps => {
    if (!existsSync(target)) return entry ? 'registered worktree is missing' : undefined;
    if (!entry || git(target, 'symbolic-ref', 'HEAD') !== entry.branch) return 'task branch changed';
    if (operationInProgress(target)) return 'task has a Git operation in progress';
    const files = git(target, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching').split('\0').filter(Boolean);
    if (files.some(line => !line.startsWith('!! ') || !deps.includes(line.slice(3)))) return 'task contains changed, untracked, or ignored files';
    if (files.length && !allowDeps) return 'task contains ignored node_modules';
    return busy(target);
  };
  let retained = taskBlock(removeNodeModules);
  if (!retained && entry) {
    const local = git(target, 'rev-parse', 'HEAD');
    if (local !== pr.headRefOid && !queueUpdate(primary, pr, local)) retained = 'task differs from merged PR and verified queue update';
    if (!retained && apply && (removeNodeModules || local !== pr.headRefOid)) {
      retained = taskBlock(removeNodeModules);
      if (!retained && git(target, 'rev-parse', 'HEAD') !== local) retained = 'task head changed';
      if (!retained && removeNodeModules) git(target, 'clean', '-fdX', '--', ...deps);
      if (!retained && local !== pr.headRefOid) git(target, 'merge', '--ff-only', '--no-overwrite-ignore', pr.headRefOid);
    }
    if (!retained && apply) {
      retained = taskBlock(false);
      if (!retained && git(target, 'rev-parse', 'HEAD') !== pr.headRefOid) retained = 'task head changed';
    }
  }
  if (retained) return [...reports, `RETAIN ${label}: ${retained} (branch ${branch} retained)`];
  if (entry && !apply) return [...reports, `READY ${label}: remove ${removeNodeModules ? 'dependencies, ' : ''}worktree and verified merged branch`];
  if (entry) git(primary, 'worktree', 'remove', target);
  const remaining = git(primary, 'worktree', 'list', '--porcelain', '-z').split('\0');
  if (existsSync(target) || remaining.includes(`worktree ${target}`)) throw new Error('Worktree removal verification failed');
  reports.push(`${entry ? 'REMOVED' : 'ABSENT'} ${label}`);

  // Squash merges have different ancestry. Recheck worktree use and compare the ref atomically.
  const ref = `refs/heads/${branch}`;
  if (remaining.includes(`branch ${ref}`)) return [...reports, `RETAIN branch ${branch}: checked out in another worktree`];
  if (!git(primary, 'branch', '--list', branch)) return [...reports, `ABSENT branch ${branch}`];
  if (git(primary, 'rev-parse', ref) !== pr.headRefOid) return [...reports, `RETAIN branch ${branch}: ref changed`];
  if (!apply) return [...reports, `READY branch ${branch}: remove verified merged branch`];
  try {
    git(primary, 'update-ref', '--no-deref', '-d', ref, pr.headRefOid);
    if (git(primary, 'branch', '--list', branch)) throw new Error('Branch still present');
  } catch {
    return [...reports, `RETAIN branch ${branch}: ref changed or deletion failed`];
  }
  reports.push(`REMOVED branch ${branch}`);
  // update-ref removes the reflog but leaves branch configuration behind.
  try { git(primary, 'config', '--local', '--remove-section', `branch.${branch}`); }
  catch (error) {
    if (!String(error.stderr).includes('no such section')) reports.push(`RETAIN branch configuration ${branch}: cleanup failed`);
  }
  return reports;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const usage = 'Usage: node scripts/finish-task.mjs --pr number (--worktree absolute-path [--remove-node-modules] | --primary-only) [--apply] [--passive-primary-pid pid]';
  if (args.length === 1 && args[0] === '--help') { console.log(usage); process.exit(0); }
  let number, worktree, apply = false, primaryOnly = false, removeNodeModules = false;
  const passivePrimaryPids = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--pr' && /^\d+$/.test(args[i + 1] ?? '')) number = args[++i];
    else if (args[i] === '--worktree' && isAbsolute(args[i + 1] ?? '')) worktree = args[++i];
    else if (args[i] === '--apply') apply = true;
    else if (args[i] === '--remove-node-modules') removeNodeModules = true;
    else if (args[i] === '--primary-only') primaryOnly = true;
    else if (args[i] === '--passive-primary-pid' && /^[1-9]\d*$/.test(args[i + 1] ?? '')
        && Number.isSafeInteger(Number(args[i + 1]))) passivePrimaryPids.push(Number(args[++i]));
    else { console.error(usage); process.exit(2); }
  }
  if (!number || Boolean(worktree) === primaryOnly) { console.error(usage); process.exit(2); }
  try {
    const cwd = process.cwd();
    const pr = JSON.parse(run(cwd, 'gh', ['pr', 'view', number, '--json', 'number,state,baseRefName,headRefName,headRefOid,mergeCommit,isCrossRepository']));
    const reports = finishTask({ cwd, worktree, primaryOnly, pr, apply, removeNodeModules, passivePrimaryPids });
    console.log(reports.join(' | '));
    if (apply && reports.some(line => line.startsWith('RETAIN '))) process.exitCode = 1;
  } catch (error) { reportFailure(error); }
}
