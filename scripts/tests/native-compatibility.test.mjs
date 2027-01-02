import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confirmCandidate, ContractMismatch, allowedRepair, gateVersion } from '../lib/cli-compatibility.mjs';
import { nativeRelease, inspectNative, downloadNative } from '../lib/native-compatibility.mjs';
import claude from '../lib/claude-contract.json' with { type: 'json' };
import antigravity from '../lib/antigravity-contract.json' with { type: 'json' };

function scratch(t) {
  const path = mkdtempSync(join(tmpdir(), 'native-compat-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
test('native discovery pins stable releases, rejects foreign archives and verifies bytes before unpacking', async t => {
  const version = '1.7.8';
  const url = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.7.8-123/linux-arm/cli_linux_arm64.tar.gz';
  const manifest = { version, url, sha512: 'a'.repeat(128) };
  const get = data => async () => JSON.stringify(data);
  const release = await nativeRelease('antigravity', get(manifest), 'arm64');
  await assert.rejects(nativeRelease('antigravity', get({ ...manifest, url: 'https://example.invalid/payload' }), 'arm64'));
  await assert.rejects(nativeRelease('claude', async () => '2.3.4-beta', 'x64'));
  const stable = await nativeRelease('claude', async (_, args) => {
    if (args.at(-1).endsWith('/stable')) return version;
    assert.ok(args.at(-1).endsWith('/' + version + '/manifest.json'));
    return JSON.stringify({ version, platforms: { 'linux-x64': { binary: 'claude', checksum: 'b'.repeat(64) } } });
  }, 'x64');
  assert.ok(stable.url.endsWith('/' + version + '/linux-x64/claude'));
  await assert.rejects(downloadNative('antigravity', release, scratch(t), async (command, args) => {
    assert.equal(command, 'curl');
    writeFileSync(args[args.indexOf('-o') + 1], 'corrupt archive');
  }), /checksum mismatch/);
});

test('native initialization sends no prompt or credentials and distinguishes refused requests from lost capabilities', async t => {
  const root = scratch(t);
  for (const [provider, spec] of Object.entries({ claude, antigravity })) {
    const agy = provider === 'antigravity';
    let response;
    const run = async (_, args, { input, env }) => {
      assert.ok(env.HOME.startsWith(root));
      assert.ok(!env.ANTHROPIC_API_KEY && !env.GOOGLE_APPLICATION_CREDENTIALS && !env.CODEX_HOME);
      if (args.includes('--version')) return agy ? '1.2.3' : '1.2.3 (Claude Code)';
      if (args.includes('--help')) return ['--version', '--help', ...spec.flags].join('\n');
      const message = JSON.parse(input);
      assert.equal(agy ? message.method : message.request.subtype, 'initialize');
      assert.ok(!input.includes('prompt'));
      return JSON.stringify(response);
    };
    const probe = () => inspectNative(provider, { version: '1.2.3', executable: provider }, join(import.meta.dirname, '../..'), root, run);
    response = agy ? { jsonrpc: '2.0', id: 'compatibility', error: { code: -32000 } }
      : { type: 'control_response', response: { request_id: 'compatibility', subtype: 'error' } };
    await assert.rejects(confirmCandidate(probe), /refused/);
    const result = agy ? { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} }, promptCapabilities: { image: true } } }
      : { models: [], commands: [] };
    response = agy ? { jsonrpc: '2.0', id: 'compatibility', result }
      : { type: 'control_response', response: { request_id: 'compatibility', subtype: 'success', response: result } };
    assert.equal((await confirmCandidate(probe)).status, 'passed');
    if (agy) delete result.agentCapabilities.sessionCapabilities.resume;
    else delete result.models;
    assert.equal((await confirmCandidate(probe)).status, 'incompatible');
  }
});

test('mixed failures, network errors and an unavailable repair login cannot spend an attempt', async () => {
  for (const errors of [[new Error('network'), new Error('network')], [new ContractMismatch(['flag']), new ContractMismatch(['protocol'])]]) {
    await assert.rejects(confirmCandidate(() => { throw errors.shift(); }), /Unconfirmed/);
  }
  const state = { repairAttempts: 0 };
  await assert.rejects(gateVersion({ inspectBaseline() {}, inspectCandidate: () => ['missing flag'], save() {},
    preflight() { throw new Error('login unavailable'); }, repair: assert.fail }, state, true), /login unavailable/);
  assert.equal(state.repairAttempts, 0);
  const adapter = 'apps/server/src/modules/agents/adapters/outbound/antigravity-acp.ts';
  assert.ok(allowedRepair([adapter], 'antigravity'));
  assert.ok(!allowedRepair([adapter], 'claude'));
  assert.ok(!allowedRepair([adapter, 'scripts/lib/native-compatibility.mjs'], 'antigravity'));
  assert.ok(!allowedRepair(['scripts/lib/antigravity-contract.json'], 'antigravity'));
});
