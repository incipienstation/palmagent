import { createHash } from 'node:crypto';
import { chmodSync, createReadStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { stableVersion, ContractMismatch } from './cli-compatibility.mjs';

const claudeBase = 'https://downloads.claude.ai/claude-code-releases';
const agyBase = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests';
const check = (ok, reason) => { if (!ok) throw new Error(reason); };
const curl = ['-q', '--fail', '--silent', '--show-error', '--proto', '=https', '--retry', '2'];

export async function nativeRelease(provider, run, arch = process.arch) {
  check(process.platform === 'linux' && ['arm64', 'x64'].includes(arch), 'Unsupported native platform');
  const get = url => run('curl', [...curl, '--max-time', '30', '--max-filesize', '2000000', url],
    { label: 'Read official release metadata', timeout: 120_000 });
  if (provider === 'claude') {
    const version = await get(claudeBase + '/stable');
    check(stableVersion(version), 'Invalid Claude stable release');
    const manifest = JSON.parse(await get(claudeBase + '/' + version + '/manifest.json'));
    const platform = 'linux-' + arch;
    const file = manifest.platforms?.[platform];
    check(manifest.version === version && file?.binary === 'claude' && /^[a-f0-9]{64}$/.test(file.checksum),
      'Invalid Claude manifest or unavailable platform');
    return { version, url: claudeBase + '/' + version + '/' + platform + '/claude', checksum: file.checksum };
  }
  check(provider === 'antigravity', 'Unknown native provider');
  const platform = arch === 'x64' ? 'linux_amd64' : 'linux_arm64';
  const { version, url, sha512 } = JSON.parse(await get(agyBase + '/' + platform + '.json'));
  const file = arch === 'x64' ? 'linux-x64/cli_linux_x64.tar.gz' : 'linux-arm/cli_linux_arm64.tar.gz';
  const prefix = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/' + version + '-';
  check(stableVersion(version) && /^[a-f0-9]{128}$/.test(sha512) && typeof url === 'string'
    && url.startsWith(prefix) && /^\d+$/.test(url.slice(prefix.length).split('/')[0])
    && url.slice(prefix.length).split('/').slice(1).join('/') === file, 'Invalid Antigravity manifest');
  return { version, url, checksum: sha512 };
}

export async function downloadNative(provider, release, directory, run) {
  const agy = provider === 'antigravity';
  const executable = join(directory, agy ? 'antigravity' : 'claude');
  const payload = agy ? join(directory, 'release.tar.gz') : executable;
  await run('curl', [...curl, '--max-time', '240', '--max-filesize', '800000000', '-o', payload, release.url],
    { label: 'Download ' + provider + ' ' + release.version, timeout: 300_000 });
  const digest = createHash(agy ? 'sha512' : 'sha256');
  for await (const chunk of createReadStream(payload)) digest.update(chunk);
  check(digest.digest('hex') === release.checksum, 'Native release checksum mismatch');
  if (agy) await run('tar', ['-xzf', payload, '--no-same-owner', '--no-same-permissions', 'antigravity'], { directory });
  chmodSync(executable, 0o700);
  return { executable, version: release.version };
}

// A successful, correlated initialization is required before considering
// capability differences. Refusals and missing replies are operational errors.
export function nativeIssues(provider, contract, help, messages) {
  const agy = provider === 'antigravity';
  const id = 'compatibility';
  const issues = [];
  if (agy) {
    const response = messages.find(m => m.id === id && m.jsonrpc === '2.0');
    const result = response?.result;
    check(!response?.error && Number.isInteger(result?.protocolVersion) && result.agentCapabilities,
      'Antigravity initialization unavailable or refused');
    if (result.protocolVersion !== contract.protocolVersion) issues.push('ACP protocol version changed');
    if (!result.agentCapabilities.sessionCapabilities?.resume) issues.push('ACP session resume missing');
    if (result.agentCapabilities.promptCapabilities?.image !== true) issues.push('ACP image support missing');
  } else {
    const response = messages.find(m => m.type === 'control_response' && m.response?.request_id === id)?.response;
    check(response?.subtype === 'success' && response.response, 'Claude initialization unavailable or refused');
    if (!Array.isArray(response.response.commands) || !Array.isArray(response.response.models)) {
      issues.push('Claude initialize catalog changed');
    }
  }
  const flags = new Set(help.match(/^\s*(?:-\w,\s*)?--[\w-]+/gm)?.map(line => line.trim().split(/\s+/).at(-1)));
  check(flags.has('--help') && flags.size >= 4 && contract.flags.length, 'Unrecognized CLI help');
  for (const flag of contract.flags) if (!flags.has(flag)) issues.push('Missing adapter option ' + flag);
  return issues;
}

export async function inspectNative(provider, cli, work, scratch, run) {
  const agy = provider === 'antigravity';
  const home = mkdtempSync(join(scratch, 'offline-'));
  const env = { HOME: home, PATH: '/usr/bin:/bin', NO_COLOR: '1', DISABLE_AUTOUPDATER: '1',
    CLAUDE_CONFIG_DIR: join(home, '.claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ANTHROPIC_BASE_URL: 'http://localhost:1' };
  const call = (args, input) => run(cli.executable, args, { directory: home, env, input, captureStderr: args.includes('--help'), timeout: 45_000, label: provider + ' offline probe' });
  try {
    const version = await call(['--version']);
    check(version === cli.version + (agy ? '' : ' (Claude Code)'), 'Unexpected native CLI version');
    const help = await call(agy ? ['acp', '--help'] : ['--help']);
    const init = agy
      ? { jsonrpc: '2.0', id: 'compatibility', method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } }
      : { type: 'control_request', request_id: 'compatibility', request: { subtype: 'initialize' } };
    const args = agy ? ['acp', '--disable-telemetry'] : ['-p', '--input-format', 'stream-json', '--output-format',
      'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio', '--no-session-persistence',
      '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--settings', '{"disableAllHooks":true}',
      '--tools', '', '--disable-slash-commands', '--no-chrome'];
    const output = await call(args, JSON.stringify(init) + '\n');
    const contract = JSON.parse(readFileSync(join(work, 'scripts/lib/' + provider + '-contract.json'), 'utf8'));
    const issues = nativeIssues(provider, contract, help, output.split('\n').map(line => JSON.parse(line)));
    if (issues.length) throw new ContractMismatch(issues);
  } finally { rmSync(home, { recursive: true, force: true }); }
}

export async function nativeAdapterTests(provider, work, run) {
  const tests = provider === 'antigravity'
    ? ['--test-name-pattern=^Antigravity Tasks', 'tests/integration/http.test.ts']
    : ['tests/contracts/adapter-contracts.test.ts', 'tests/integration/claude-sdk.test.ts'];
  const result = await run('pnpm', ['--filter', '@palmagent/server', 'exec', 'node', '--import', 'tsx', '--test',
    '--test-reporter=tap', ...tests], { directory: work, label: provider + ' adapter contracts' });
  check(/^# pass [1-9]\d*$/m.test(result), 'No adapter contracts passed');
}
