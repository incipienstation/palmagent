import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const stableVersion = value => typeof value === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)
  && value.split('.').every(part => Number.isSafeInteger(Number(part)));
export function compareVersions(a, b) {
  if (![a, b].every(stableVersion)) throw new Error('Expected exact stable CLI versions');
  const right = b.split('.').map(Number);
  return a.split('.').map(Number).reduce((result, n, i) => result || n - right[i], 0);
}
export function nextPatch(version) {
  if (!stableVersion(version)) throw new Error('Invalid CLI version');
  const parts = version.split('.').map(Number);
  parts[2]++;
  const result = parts.join('.');
  if (!stableVersion(result)) throw new Error('CLI version overflow');
  return result;
}
export function lastSupported(lane, provider = 'codex') {
  if (!stableVersion(lane.exclusiveMaximum) || !stableVersion(lane.minimum)
    || lane.range !== '>=' + lane.minimum + ' <' + lane.exclusiveMaximum) throw new Error('Inconsistent compatibility metadata');
  // Claude's historical minor-wide support is independent of stable channel checks.
  if (provider === 'claude') {
    const verified = lane.verifiedThrough ?? lane.minimum;
    if (compareVersions(verified, lane.minimum) < 0 || compareVersions(verified, lane.exclusiveMaximum) >= 0) {
      throw new Error('Invalid verified Claude version');
    }
    return verified;
  }
  const parts = lane.exclusiveMaximum.split('.').map(Number);
  if (!parts[2]) throw new Error('Compatibility ceiling must follow the last verified patch');
  parts[2]--;
  return parts.join('.');
}
export function pendingVersions(metadata, baseline) {
  const latest = metadata['dist-tags']?.latest;
  if (!stableVersion(latest) || !Array.isArray(metadata.versions)) throw new Error('Malformed Codex registry metadata');
  return metadata.versions.filter(stableVersion)
    .filter(version => compareVersions(version, baseline) > 0 && compareVersions(version, latest) <= 0)
    .sort(compareVersions);
}
// The PR check list can briefly describe the previous head after a push, or
// the previous attempt after a rerun. Correlate its aggregate job with Actions.
export function promotionCheckStatus(state, checks, info) {
  const validate = checks?.find(check => check.name === 'validate');
  const job = info?.jobs?.find(job => job.name === 'validate' && job.url === validate?.link);
  if (!job || info.headSha !== state.head || info.headBranch !== state.branch || info.event !== 'pull_request'
    || info.workflowName !== 'ci' || info.status !== 'completed' || job.status !== 'completed'
    || checks.some(check => check.bucket === 'pending')) return 'pending';
  if (state.ciRetryHead === state.head && state.ciRetryRun === info.databaseId
    && state.ciRetryAttempt === info.attempt) return 'pending';
  if (validate.state.toLowerCase() !== job.conclusion) return 'pending';
  return info.conclusion === 'success' && checks.every(check => check.bucket === 'pass') ? 'passed' : 'failed';
}

export function saveState(path, state) {
  const temp = path + '.' + process.pid + '.tmp';
  writeFileSync(temp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  renameSync(temp, path);
}

export class ContractMismatch extends Error {
  constructor(issues) { super(issues.join(', ')); this.issues = issues; }
}

// Only two identical, positive contract observations can authorize spending.
// A timeout, failed command, malformed response or auth refusal is never evidence.
export async function confirmCandidate(probe) {
  let previous;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return { status: 'passed', receipt: await probe() }; }
    catch (error) {
      if (attempt && error instanceof ContractMismatch && previous instanceof ContractMismatch
        && JSON.stringify(error.issues) === JSON.stringify(previous.issues)) {
        return { status: 'incompatible', issues: error.issues };
      }
      if (attempt) throw new Error('Unconfirmed compatibility failure: ' + error.message);
      previous = error;
    }
  }
}

// Only a completed compatibility failure can cross the paid boundary. Setup,
// downloads, baseline failures and exceptions propagate without invoking repair.
export async function gateVersion({ inspectBaseline, inspectCandidate, repair, verifyRepair, save, preflight }, state, allowRepair, repairedMode = 'repaired-live') {
  if (state.repairAttempts) return { status: 'held', reason: 'A repair was already attempted for this version' };
  const baseline = await inspectBaseline();
  const issues = await inspectCandidate(baseline);
  if (!Array.isArray(issues)) throw new Error('Invalid compatibility result');
  if (!issues.length) return { status: 'passed', mode: 'schema-contract' };
  state.issues = issues;
  await save();
  if (!allowRepair) return { status: 'held', reason: 'Compatibility failed; paid repair is disabled' };
  await preflight?.();
  // Persist BEFORE spawning: a crash, timeout or service restart must not spend
  // again on the next scheduled run, even when the first result was lost.
  state.repairAttempts = 1;
  state.stage = 'repair-started';
  await save();
  await repair(issues);
  await verifyRepair();
  return { status: 'passed', mode: repairedMode };
}

export const metadataFiles = [
  'packages/shared/src/agent-compatibility.json',
  'plugins/claude/agent-compatibility.json',
  'plugins/codex/plugins/palmagent/agent-compatibility.json',
  'docs/CODEX-COMPATIBILITY.md', 'docs/codex-compatibility-runs.json',
];
const adapters = 'apps/server/src/modules/agents/adapters/outbound/';
const contracts = 'apps/server/tests/contracts/adapter-contracts.test.ts';
export const repairFiles = {
  codex: [adapters + 'codex.ts', adapters + 'codex-interactive.ts', contracts, 'scripts/lib/codex-protocol-contract.mjs'],
  antigravity: [adapters + 'antigravity-acp.ts', 'apps/server/tests/support/acp-peer.mjs', 'scripts/lib/antigravity-contract.json'],
  claude: [adapters + 'claude-socket.ts', adapters + 'claude-sdk.ts', adapters + 'claude-acp.ts',
    contracts, 'apps/server/tests/integration/claude-sdk.test.ts', 'scripts/lib/claude-contract.json'],
};
export const evidencePath = provider => 'docs/' + provider + '-compatibility-runs.json';
export function allowedChanges(paths, repaired = false, provider = 'codex') {
  const files = provider === 'codex' ? metadataFiles : [...metadataFiles.slice(0, 3), evidencePath(provider)];
  return paths.length > 0 && paths.every(path => files.includes(path) || repaired && repairFiles[provider].includes(path));
}
export function allowedRepair(paths, provider) {
  return paths.some(path => path.startsWith(adapters)) && paths.every(path => repairFiles[provider].includes(path));
}
export function updateCompatibility(cwd, version, receipt, provider = 'codex') {
  const path = join(cwd, metadataFiles[0]);
  const metadata = JSON.parse(readFileSync(path, 'utf8'));
  const lane = metadata[provider];
  const baseline = lastSupported(lane, provider);
  if (compareVersions(version, baseline) <= 0) throw new Error('Refusing non-increasing support update');
  if (provider === 'claude') lane.verifiedThrough = version;
  if (compareVersions(version, lane.exclusiveMaximum) >= 0) {
    lane.exclusiveMaximum = nextPatch(version);
    lane.range = '>=' + lane.minimum + ' <' + lane.exclusiveMaximum;
  }
  writeFileSync(path, JSON.stringify(metadata, null, 2) + '\n');
  if (provider === 'codex') updateCodexDocument(cwd, lane.range);
  const records = join(cwd, evidencePath(provider));
  let entries;
  try { entries = JSON.parse(readFileSync(records, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; entries = []; }
  entries.push({ version, baseline, ...receipt });
  writeFileSync(records, JSON.stringify(entries, null, 2) + '\n');
}
function updateCodexDocument(cwd, range) {
  const document = join(cwd, 'docs/CODEX-COMPATIBILITY.md');
  const original = readFileSync(document, 'utf8');
  const start = original.indexOf('The declared Codex range is ');
  const end = original.indexOf('The shared metadata', start);
  if (start < 0 || end < 0) throw new Error('Compatibility document header was not recognized');
  writeFileSync(document, original.slice(0, start) + 'The declared Codex range is ' +
    String.fromCharCode(96) + range + String.fromCharCode(96) + '.\n' + original.slice(end));
}
