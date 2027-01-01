import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Keep subprocess diagnostics available without echoing payloads, command lines or credentials.
export function command(program, args, options = {}) {
  return execFileSync(program, args, {
    encoding: 'utf8', stdio: 'pipe', timeout: 60_000, maxBuffer: 16 * 1024 * 1024, ...options,
  }).trim();
}

export function operationInProgress(cwd) {
  return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'index.lock']
    .some(name => existsSync(resolve(cwd, command('git', ['rev-parse', '--git-path', name], { cwd }))));
}

export function reportFailure(error, hint = '') {
  let message = error instanceof SyntaxError ? 'Invalid command response. Check the expected data format.' : error.message;
  if (error.cmd || error.syscall?.startsWith('spawn')) {
    const path = join(mkdtempSync(join(tmpdir(), 'palmagent-task-')), 'failure.log');
    writeFileSync(path, [error.stdout, error.stderr].filter(Boolean).join('\n'), { mode: 0o600 });
    message = `${error.cmd?.split(' ').slice(0, 2).join(' ') ?? 'Command'} failed (${error.code ?? error.signal ?? error.status}). See ${path}`;
  }
  console.error([message, hint].filter(Boolean).join(' '));
  process.exitCode = 1;
}
