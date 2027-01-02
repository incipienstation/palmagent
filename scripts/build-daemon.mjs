// Build every supported native package artifact; consumers never need a build toolchain.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqliteToolchain } from './lib/native-toolchain.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (program, args) => execFileSync(program, args, { cwd: root, encoding: 'utf8' }).trim();
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const sourceCommit = run('git', ['rev-parse', 'HEAD']);
const sysroot = run('rustc', ['--print', 'sysroot']);
const host = run('rustc', ['-vV']).match(/^host: (.+)$/m)?.[1];
if (!host) throw new Error('Cannot identify the Rust host toolchain');
const linker = join(sysroot, 'lib', 'rustlib', host, 'bin', process.platform === 'win32' ? 'rust-lld.exe' : 'rust-lld');
const targets = { 'linux-x64': 'x86_64-unknown-linux-musl', 'linux-arm64': 'aarch64-unknown-linux-musl' };
const selectedPlatform = process.env.PALMAGENT_NATIVE_PLATFORM;
if (selectedPlatform && !Object.hasOwn(targets, selectedPlatform)) throw new Error('Unsupported native build platform');
const output = join(root, 'build', 'daemon');
const artifacts = {};
const applicationArtifacts = {};
const apiArtifacts = {};
const toolchain = await sqliteToolchain(root);
try {
for (const [platform, target] of Object.entries(targets)) {
  if (selectedPlatform && selectedPlatform !== platform) continue;
  execFileSync('cargo', ['build', '--release', '--locked', '--package', 'palmagentd', '--package', 'palmagent-runtime', '--target', target], {
    cwd: root, stdio: 'inherit', env: { ...process.env, ...toolchain.environment(target),
      PALMAGENT_PRODUCT_VERSION: version, PALMAGENT_SOURCE_COMMIT: sourceCommit,
      CARGO_TARGET_DIR: join(root, 'target'),
      [`CARGO_TARGET_${target.replaceAll('-', '_').toUpperCase()}_LINKER`]: linker,
      // Panic strings and source locations in public native artifacts must not embed builder paths.
      RUSTFLAGS: `--remap-path-prefix=${root}=. --remap-path-prefix=${homedir()}=.`,
    },
  });
  const directory = join(output, platform);
  mkdirSync(directory, { recursive: true });
  const api = join(directory, 'palmagent-api');
  execFileSync('go', ['build', '-mod=readonly', '-trimpath', '-buildvcs=false', `-ldflags=-s -w -X main.version=${version} -X main.sourceCommit=${sourceCommit}`, '-o', api, './cmd/palmagent-api'], {
    cwd: join(root, 'apps', 'task-watch'), stdio: 'inherit',
    env: { ...process.env, GOOS: 'linux', GOARCH: platform === 'linux-x64' ? 'amd64' : 'arm64', CGO_ENABLED: '0' },
  });
  chmodSync(api, 0o755);
  apiArtifacts[platform] = createHash('sha256').update(readFileSync(api)).digest('hex');
  const binary = join(directory, 'palmagentd');
  copyFileSync(join(root, 'target', target, 'release', 'palmagentd'), binary);
  chmodSync(binary, 0o755);
  artifacts[platform] = createHash('sha256').update(readFileSync(binary)).digest('hex');
  const application = join(directory, 'palmagent-runtime');
  copyFileSync(join(root, 'target', target, 'release', 'palmagent-runtime'), application);
  chmodSync(application, 0o755);
  applicationArtifacts[platform] = createHash('sha256').update(readFileSync(application)).digest('hex');
}
} finally { toolchain.close(); }
writeFileSync(join(output, 'manifest.json'), JSON.stringify({ protocol: 1, hostReadiness: 1, applicationRuntime: 1, routineHost: 1, terminalHost: 1, executionHost: 1, installationPolicy: 1, cli: 1, version, sourceCommit, artifacts, applicationArtifacts, apiArtifacts }, null, 2) + '\n');
