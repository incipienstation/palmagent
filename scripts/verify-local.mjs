import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localScope, requireVerificationNode, runVerification, verificationSteps } from './lib/local-verification.mjs';

const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let base = 'origin/develop', planOnly = false, extended = false, adr = false, timeoutMs, resume;
const args = process.argv.slice(2);
const usage = 'Usage: node scripts/verify-local.mjs [--plan] [--adr] [--extended] [--base remote/branch|commit] [--timeout-seconds 1..86400] [--resume log-directory]';
if (args.length === 1 && args[0] === '--help') {
  console.log(`${usage}
Scan outgoing commits against a refreshed origin/develop or explicit base. --adr checks decisions at this base.
--plan lists checks without running them. --extended adds regressions (install dependencies and Chromium as needed).
--resume reuses matching extended source checks. Builds and artifact checks rerun.
Default timeouts are 600 seconds per check and 900 for browsers.`);
  process.exit(0);
}
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--plan') planOnly = true;
  else if (args[i] === '--adr') adr = true;
  else if (args[i] === '--extended') extended = true;
  else if (args[i] === '--resume' && args[i + 1] && !args[i + 1].startsWith('-')) resume = args[++i];
  else if (args[i] === '--base' && args[i + 1] && !args[i + 1].startsWith('-')) base = args[++i];
  else if (args[i] === '--timeout-seconds' && /^\d+$/.test(args[i + 1] ?? '')
    && Number(args[i + 1]) > 0 && Number(args[i + 1]) <= 86400) timeoutMs = Number(args[++i]) * 1000;
  else {
    console.error(usage);
    process.exit(2);
  }
}
if (!planOnly) {
  try { requireVerificationNode(cwd); }
  catch (error) { console.error(error.message); process.exit(1); }
}
extended = extended || Boolean(resume);
const result = localScope(cwd, base, { extended });
if (result.reason) {
  console.error(result.reason);
  process.exit(1);
}
const steps = verificationSteps(result, { extended, adr });
if (planOnly) {
  console.log(`Checks: ${steps.map(step => step.id).join(', ')}`);
} else {
  const controller = new AbortController();
  const interrupt = () => controller.abort('SIGINT');
  const terminate = () => controller.abort('SIGTERM');
  process.on('SIGINT', interrupt); process.on('SIGTERM', terminate);
  try {
    process.exitCode = await runVerification(steps, {
      cwd, signal: controller.signal, timeoutMs, context: extended ? result : undefined, resume, compact: true,
    });
    if (!process.exitCode && !extended) console.log(`PASS ${steps.map(step => step.id).join(', ')} ${result.head}`);
  }
  finally { process.off('SIGINT', interrupt); process.off('SIGTERM', terminate); }
}
