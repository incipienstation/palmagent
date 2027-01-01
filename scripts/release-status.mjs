#!/usr/bin/env node
// A partial publication is useful recovery evidence. --published requires the selected channel and source.
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { RELEASE_PUBLIC_KEYS, StandaloneManifestSchema } from '../packages/shared/src/standalone.ts';
import { verifySignedPayload } from '../apps/server/src/platform/filesystem/release-artifact.ts';
import { DISTRIBUTION } from './lib/product.mjs';
import { registryMetadata, registryTarball } from './lib/release-github.mjs';
import { versionPolicy } from './lib/release-version.mjs';
import { readChannel } from './lib/standalone-release.mjs';
import { command, reportFailure } from './lib/task-command.mjs';

function remote(tag) {
  const [owner, name] = new URL(DISTRIBUTION.repositoryUrl).pathname.slice(1).split('/');
  const query = `query($owner:String!, $name:String!, $ref:String!, $tag:String!) {
    repository(owner:$owner, name:$name) {
      ref(qualifiedName:$ref) { target { ... on Tag { target { oid } } } }
      release(tagName:$tag) { url isDraft isPrerelease }
    }
  }`;
  const result = JSON.parse(command('gh', ['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner}`,
    '-f', `name=${name}`, '-f', `ref=refs/tags/${tag}`, '-f', `tag=${tag}`]));
  if (result.errors || !result.data?.repository) throw new Error('GitHub release metadata unavailable.');
  return result.data.repository;
}

async function readManifest(index) {
  const response = await fetch(index.releaseManifestUrl, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Release manifest unavailable (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 64 * 1024 || createHash('sha256').update(bytes).digest('hex') !== index.releaseManifestSha256) {
    throw new Error('Signed channel and release manifest differ.');
  }
  return StandaloneManifestSchema.parse(verifySignedPayload(bytes, RELEASE_PUBLIC_KEYS));
}

export async function releaseStatus(version, { commit, published, npmSha } = {}, {
  lookup = remote, channel = readChannel, registry = registryMetadata, tarball = registryTarball, manifest = readManifest,
} = {}) {
  const stable = versionPolicy(version).channel === 'latest';
  const name = stable ? 'stable' : 'preview';
  if ((published || commit !== undefined) && !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Expected --commit with the full source SHA.');
  if ((published && stable || npmSha !== undefined) && (!stable || !/^[a-f0-9]{64}$/.test(npmSha))) {
    throw new Error('Use --npm-sha256 with the reviewed Stable candidate tarball hash only.');
  }
  const { ref, release } = lookup(`v${version}`);
  const source = ref?.target?.target?.oid;
  const index = (await channel(name))?.value;
  const selected = index?.version;
  const facts = [`v${version} tag ${source ?? (ref ? 'unannotated' : 'absent')}`,
    release ? `${release.isDraft ? 'draft' : 'public'} ${release.url}` : 'no release', `${name} ${selected ?? 'absent'}`];
  const issues = [];
  if (ref && (!source || (commit && source !== commit))) issues.push('tag identity mismatch');
  if (release && release.isPrerelease === stable) issues.push('release channel mismatch');
  if (published && (!source || !release || release.isDraft || selected !== version)) issues.push('publication incomplete');
  if (published && !issues.length) {
    const artifact = await manifest(index);
    if (artifact.version !== version || artifact.sourceCommit !== commit || artifact.npm?.sha256 !== npmSha) {
      issues.push('manifest differs from the reviewed candidate');
    } else facts.push(`producer ${DISTRIBUTION.repositoryUrl}/actions/runs/${artifact.runId}`);
  }
  if (stable) {
    const metadata = await registry();
    const pkg = metadata.versions[version], latest = metadata['dist-tags'].latest;
    facts.push(`npm ${pkg ? 'present' : 'absent'}, latest ${latest ?? 'absent'}`);
    if (pkg && npmSha) {
      const bytes = await tarball(pkg);
      if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== pkg.dist.integrity
          || createHash('sha256').update(bytes).digest('hex') !== npmSha) issues.push('npm bytes differ from registry or candidate');
      else facts.push('npm bytes verified');
    }
    if (published && (!pkg || latest !== version)) issues.push('npm publication incomplete');
  }
  if (issues.length) throw new Error([...facts, ...issues].join(' | '));
  return facts.join(' | ');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const usage = 'Usage: node scripts/release-status.mjs <version> [--commit <sha>] [--npm-sha256 <candidate-tarball-hash>] [--published]';
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: {
      commit: { type: 'string' }, 'npm-sha256': { type: 'string' }, published: { type: 'boolean' }, help: { type: 'boolean' },
    } });
    if (values.help) { console.log(usage); process.exit(0); }
    if (positionals.length !== 1) throw new Error(usage);
    console.log(await releaseStatus(positionals[0], { ...values, npmSha: values['npm-sha256'] }));
  } catch (error) { reportFailure(error); }
}
