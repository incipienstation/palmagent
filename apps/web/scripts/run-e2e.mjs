import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createWebHarness } from './web-harness.mjs';

const require = createRequire(import.meta.url);
let child;
let interrupted;
const interrupt = signal => { interrupted = signal; child?.kill(signal); };
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
const webDir = fileURLToPath(new URL('..', import.meta.url));
let harness, outputDir;
const run = (args, env = process.env) => {
  child = spawn(process.execPath, args, { cwd: webDir, env, stdio: 'inherit' });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 143)));
  });
};
try {
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args,
    options: { shard: { type: 'string' } },
    strict: false,
    allowPositionals: true,
  });
  // Partition the game files alongside Playwright when CI splits the browser suite.
  const gameShard = values.shard ? [`--test-shard=${values.shard}`] : [];
  process.exitCode = await run(['--import', require.resolve('tsx'), '--test', ...gameShard, 'tests/game/*.test.ts']);
  if (!interrupted && process.exitCode === 0) {
    harness = await createWebHarness();
    outputDir = join(webDir, 'test-results', harness.runId);
    const browserEnv = {
      ...process.env, E2E_BASE_URL: harness.urls[0], E2E_STATEFUL_URL: harness.urls[1], E2E_OUTPUT_DIR: outputDir,
    };
    // The final quarter contains slower browser cases. Keep the four CI runners busy together.
    if (values.shard?.endsWith('/4')) browserEnv.PWTEST_SHARD_WEIGHTS ??= '25:27:25:23';
    if (!interrupted) process.exitCode = await run([require.resolve('@playwright/test/cli'), 'test', ...args], browserEnv);
  }
} finally {
  await harness?.close();
  process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt);
  if (interrupted) process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
  if (process.exitCode === 0 && outputDir) await rm(outputDir, { recursive: true, force: true });
}
