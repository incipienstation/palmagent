#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateCandidate } from './release-candidate.mjs';
import { checkTag } from './release-tag.mjs';
import { publishPackage, validatePublicationEnvironment } from './release-publish.mjs';
import { github, githubPages, registryMetadata, registryTarball } from './lib/release-github.mjs';
import { compareVersions } from './lib/release-version.mjs';
import { releaseTiming } from './lib/release-timing.mjs';
import { signReleaseDocument } from './lib/standalone-release.mjs';
import { preflightStandalonePublication, stageStandaloneChannel } from './lib/release-pages.mjs';
import { verifySignedPayload } from '../apps/server/src/platform/filesystem/release-artifact.ts';

const assert = (condition, message) => { if (!condition) throw new Error(message); };

// Called only inside the channel environment, after the Stable approval boundary.
export function ensureReleaseTag(cwd, identity, api, tagWriteApi = api) {
  const tags = api('git/matching-refs/tags/' + identity.tag);
  const existing = tags.find((ref) => ref.ref === `refs/tags/${identity.tag}`);
  if (existing) {
    assert(existing.object.type === 'tag', 'Release tag must be annotated');
    const object = api(`git/tags/${existing.object.sha}`);
    assert(object.tag === identity.tag && object.object.type === 'commit' && object.object.sha === identity.commit, 'Existing tag targets different source');
    return existing.object.sha;
  }
  const object = tagWriteApi('git/tags', { method: 'POST', body: {
    tag: identity.tag, object: identity.commit, type: 'commit', message: `Palmagent ${identity.version}\nSource: ${identity.commit}\n`,
  } });
  tagWriteApi('git/refs', { method: 'POST', body: { ref: `refs/tags/${identity.tag}`, sha: object.sha } });
  return object.sha;
}

export function ensureReleaseDraft(identity, candidate, releases, api) {
  const matches = releases.filter((release) => release.tag_name === identity.tag);
  assert(matches.length <= 1, 'Multiple releases for one tag');
  if (matches.length) {
    const release = matches[0];
    assert(release.prerelease === (identity.channel === 'next'), 'Existing release channel differs');
    return release;
  }
  return api('releases', { method: 'POST', body: {
    tag_name: identity.tag, target_commitish: identity.commit, name: `Palmagent ${identity.version}`,
    body: `${candidate.notes}\nSource commit: \`${identity.commit}\`\n\nValidation: ${candidate.runUrl}\n`,
    draft: true, prerelease: identity.channel === 'next', make_latest: 'false',
  } });
}

export function refreshRelease(release, api) {
  assert(release?.id, 'Existing release has no immutable id');
  const current = api(`releases/${release.id}`);
  assert(current?.id === release.id && current.tag_name === release.tag_name,
    'Release identity changed while refreshing assets');
  assert(current.prerelease === release.prerelease, 'Release channel changed while refreshing assets');
  const assets = api(`releases/${release.id}/assets?per_page=100`);
  assert(Array.isArray(assets), 'Release asset inventory is malformed');
  return { ...current, assets };
}

export function ensureReleaseAssets(release, files, { download, upload, refresh }) {
  const reconcile = refresh ?? (() => release);
  let current = reconcile(release);
  assert(Array.isArray(current.assets), 'Release asset inventory is malformed');
  for (const [name, bytes] of Object.entries(files)) {
    const existing = current.assets.filter((asset) => asset.name === name);
    assert(existing.length <= 1, 'Duplicate release assets');
    if (existing.length) {
      assert(download(existing[0]).equals(bytes), `Existing release asset differs: ${name}`);
    } else {
      assert(current.draft, 'Published release is missing an immutable asset');
      try {
        upload(name, bytes);
        if (refresh) {
          current = reconcile(release);
          const uploaded = current.assets.filter((asset) => asset.name === name);
          assert(uploaded.length === 1, `Uploaded release asset is not visible: ${name}`);
          assert(download(uploaded[0]).equals(bytes), `Uploaded release asset differs: ${name}`);
        }
      } catch (error) {
        // The upload may have succeeded remotely before the client observed a
        // duplicate or transport error. Reconcile the immutable asset before
        // surfacing the failure; never overwrite or blindly retry it.
        let observed;
        if (!refresh) throw error;
        try { observed = reconcile(release); } catch { throw error; }
        const uploaded = observed.assets.filter((asset) => asset.name === name);
        assert(uploaded.length <= 1, 'Duplicate release assets');
        if (!uploaded.length) throw error;
        assert(download(uploaded[0]).equals(bytes), `Existing release asset differs: ${name}`);
        current = observed;
        continue;
      }
    }
  }
  return current;
}

export async function finalizeRelease(cwd, directory, environment, adapters = {}) {
  const { RELEASE_TAG_TOKEN: tagToken, ...env } = environment;
  assert(env.GITHUB_ACTIONS === 'true' && env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 'Finalization requires the protected Actions job');
  const measure = adapters.measure ?? releaseTiming({ summaryFile: env.GITHUB_STEP_SUMMARY });
  const candidate = await measure('candidate-validation', () => validateCandidate(cwd, directory, { commit: env.RELEASE_COMMIT, runId: env.CANDIDATE_RUN_ID,
    repository: env.GH_REPO, sha256: env.EXPECTED_ARTIFACT_SHA256 }));
  assert(env.EXPECTED_ARTIFACT_SHA256, 'Finalization requires the pre-approval checksum');
  assert(env.RELEASE_ENVIRONMENT === candidate.environment, 'Finalization environment mismatch');
  const api = adapters.api ?? ((path, options) => github(env.GH_REPO, path, options));
  if (candidate.schemaVersion === 2) return finalizeStandalone(cwd, directory, env, adapters, candidate, api, measure, tagToken);
  assert(candidate.channel !== 'next', 'Preview publication requires a standalone candidate; npm prereleases are disabled');
  validatePublicationEnvironment(candidate, api(`environments/${candidate.environment}`));
  assert(env.NPM_PUBLISH_ENABLED === 'true', 'Publication is not enabled');
  const metadata = adapters.metadata ?? registryMetadata;
  await measure('registry-preflight', async () => {
    const before = await metadata();
    const current = before['dist-tags'][candidate.channel];
    assert(!current || compareVersions(current, candidate.version) <= 0, 'Candidate is older than the published channel; refusing to move it backwards');
    const integrity = `sha512-${createHash('sha512').update(readFileSync(candidate.path)).digest('base64')}`;
    assert(!before.versions[candidate.version] || before.versions[candidate.version].dist?.integrity === integrity,
      'Published version has different package bytes; never overwrite or reuse it');
  });
  // Validate every supplied byte and the environment before any remote tag or release write.
  const identity = await measure('release-tag', () => {
    const tagObject = ensureReleaseTag(cwd, candidate, api);
    if (!adapters.skipFetch) execFileSync('git', ['fetch', 'origin', `refs/tags/${candidate.tag}:refs/tags/${candidate.tag}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    return adapters.checkTag ? adapters.checkTag(candidate, tagObject) : checkTag(cwd, candidate.tag, candidate.commit, tagObject);
  });
  const manifest = { ...identity, filename: candidate.filename, sha256: candidate.sha256, runUrl: candidate.runUrl };
  const notes = readFileSync(join(directory, 'RELEASE_NOTES.md'), 'utf8');
  const release = await measure('release-assets', () => {
    const releases = adapters.releases ? adapters.releases() : githubPages(env.GH_REPO, 'releases');
    const release = ensureReleaseDraft(identity, { ...candidate, notes }, releases, api);
    const files = {
      [candidate.filename]: readFileSync(candidate.path),
      'release.json': Buffer.from(JSON.stringify(manifest, null, 2) + '\n'),
      'SHA256SUMS': readFileSync(join(directory, 'SHA256SUMS')),
    };
    return ensureReleaseAssets(release, files, {
      ...(adapters.assets ?? {
        download: (asset) => github(env.GH_REPO, `releases/assets/${asset.id}`, { binary: true }),
        upload: (name) => {
          // gh uploads from disk; no clobber flag is ever used. Partial drafts fill only missing assets.
          if (name === 'release.json') writeFileSync(join(directory, name), files[name]);
          execFileSync('gh', ['release', 'upload', candidate.tag, join(directory, name), '--repo', env.GH_REPO], { stdio: ['ignore', 'pipe', 'pipe'] });
        },
      }),
      refresh: (value) => adapters.refreshRelease
        ? adapters.refreshRelease(value)
        : refreshRelease(value, api),
    });
  });
  const result = await publishPackage(candidate, {
    env, measure, registryVersion: async (version) => (await metadata()).versions[version] ?? null,
    run: adapters.publish ?? ((command, args) => execFileSync(command, args, { stdio: 'inherit', env: { ...env, ALLOW_PUBLISH: '1' } })),
  });
  await measure('published-integrity', async () => {
    const registry = await metadata();
    const bytes = await (adapters.tarball ?? registryTarball)(registry.versions[candidate.version]);
    assert(createHash('sha256').update(bytes).digest('hex') === candidate.sha256, 'Published tarball differs from candidate');
    assert(createHash('sha512').update(bytes).digest('base64') === registry.versions[candidate.version].dist.integrity.slice(7), 'Published tarball integrity differs from registry');
    assert(registry['dist-tags'][candidate.channel] === candidate.version, 'Registry dist-tag differs; inspect before changing it');
  });
  // Public release creation is the success marker used by Preview's next baseline.
  // A failed upload or registry verification leaves the exact draft available for recovery.
  if (release.draft) await measure('release-publication', () => api(`releases/${release.id}`, { method: 'PATCH', body: { draft: false, make_latest: candidate.channel === 'latest' ? 'true' : 'false' } }));
  return { ...manifest, publication: result, releaseUrl: release.html_url };
}

async function finalizeStandalone(cwd, directory, env, adapters, candidate, api, measure, tagToken) {
  assert(env.STANDALONE_PUBLISH_ENABLED === 'true', 'Standalone publication is not enabled');
  const protection = api(`environments/${candidate.environment}`);
  assert(protection.name === candidate.environment, 'Publication environment mismatch');
  if (candidate.channel === 'latest') {
    validatePublicationEnvironment(candidate, protection);
    assert(env.NPM_PUBLISH_ENABLED === 'true', 'Stable npm publication is not enabled');
  }
  const manifest = candidate.manifest;
  const signed = (adapters.sign ?? signReleaseDocument)(manifest, env.RELEASE_SIGNING_KEY_ID, env.RELEASE_SIGNING_KEY);
  // The shipped client, not just the current workflow tooling, must trust the
  // key used for this release. This matters when rotating keys during recovery.
  const sourceTrust = JSON.parse(readFileSync(join(cwd, 'packages/shared/src/release-trust.json'), 'utf8'));
  verifySignedPayload(signed, sourceTrust.keys);
  const state = await measure('standalone-preflight', () => (adapters.standalonePreflight ?? preflightStandalonePublication)(manifest, signed, env));
  const channel = candidate.channel === 'next' ? 'preview' : 'stable';
  const current = adapters.channel ? await adapters.channel(channel) : state.channels[channel];
  assert(!current || compareVersions(current.value.version, candidate.version) <= 0, 'Candidate is older than the published channel');
  const signedHash = createHash('sha256').update(signed).digest('hex');
  assert(current?.value.version !== candidate.version || current.value.releaseManifestSha256 === signedHash, 'Published release manifest differs');
  const metadata = adapters.metadata ?? registryMetadata;
  let npmCandidate;
  if (manifest.npm) {
    npmCandidate = { ...candidate, ...manifest.npm, path: join(directory, manifest.npm.filename) };
    await measure('registry-preflight', async () => {
      const before = await metadata();
      assert(!before['dist-tags'].latest || compareVersions(before['dist-tags'].latest, candidate.version) <= 0, 'Stable npm channel is newer');
      const integrity = `sha512-${createHash('sha512').update(readFileSync(npmCandidate.path)).digest('base64')}`;
      assert(!before.versions[candidate.version] || before.versions[candidate.version].dist?.integrity === integrity, 'Stable npm version contains different bytes');
    });
  }
  const identity = await measure('release-tag', () => {
    // Preview may resume an older reviewed commit whose workflow files differ from develop.
    // Only the two tag mutations use the repository-scoped App credential.
    const tagWriteApi = candidate.channel === 'next' && tagToken
      ? adapters.tagWriteApi ?? ((path, options) => github(env.GH_REPO, path, options, { token: tagToken }))
      : api;
    const tagObject = ensureReleaseTag(cwd, candidate, api, tagWriteApi);
    if (!adapters.skipFetch) execFileSync('git', ['fetch', 'origin', `refs/tags/${candidate.tag}:refs/tags/${candidate.tag}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    return adapters.checkTag ? adapters.checkTag(candidate, tagObject) : checkTag(cwd, candidate.tag, candidate.commit, tagObject);
  });
  const receipt = { ...identity, distribution: 'standalone', filename: 'standalone.json', sha256: signedHash, runUrl: candidate.runUrl };
  const files = {
    'standalone.json': signed,
    'standalone-manifest.json': readFileSync(candidate.path),
    'release.json': Buffer.from(JSON.stringify(receipt, null, 2) + '\n'),
    'SHA256SUMS': readFileSync(join(directory, 'SHA256SUMS')),
  };
  for (const artifact of manifest.artifacts) files[artifact.filename] = readFileSync(join(directory, artifact.filename));
  if (manifest.npm) files[manifest.npm.filename] = readFileSync(npmCandidate.path);
  const release = await measure('release-assets', () => {
    const draft = ensureReleaseDraft(identity, { ...candidate, notes: readFileSync(join(directory, 'RELEASE_NOTES.md'), 'utf8') },
      adapters.releases ? adapters.releases() : githubPages(env.GH_REPO, 'releases'), api);
    return ensureReleaseAssets(draft, files, {
      ...(adapters.assets ?? {
        download: asset => github(env.GH_REPO, `releases/assets/${asset.id}`, { binary: true }),
        upload: (name, bytes) => {
          writeFileSync(join(directory, name), bytes);
          execFileSync('gh', ['release', 'upload', candidate.tag, join(directory, name), '--repo', env.GH_REPO], { stdio: ['ignore', 'pipe', 'pipe'] });
        },
      }),
      refresh: value => adapters.refreshRelease ? adapters.refreshRelease(value) : refreshRelease(value, api),
    });
  });
  let npmPublication;
  if (npmCandidate) {
    npmPublication = await publishPackage(npmCandidate, { env, measure, registryVersion: async version => (await metadata()).versions[version] ?? null,
      run: adapters.publish ?? ((command, args) => execFileSync(command, args, { stdio: 'inherit', env: { ...env, ALLOW_PUBLISH: '1' } })),
    });
    await measure('published-integrity', async () => {
      const registry = await metadata(), bytes = await (adapters.tarball ?? registryTarball)(registry.versions[candidate.version]);
      assert(createHash('sha256').update(bytes).digest('hex') === manifest.npm.sha256 && registry['dist-tags'].latest === candidate.version, 'Published Stable npm identity differs');
    });
  }
  if (release.draft) await measure('release-publication', () => api(`releases/${release.id}`, { method: 'PATCH', body: { draft: false, make_latest: candidate.channel === 'latest' ? 'true' : 'false' } }));
  await measure('standalone-public-integrity', async () => {
    if (adapters.verifyPublicStandalone) return adapters.verifyPublicStandalone(manifest, signed);
    const response = await fetch(`${manifest.artifacts[0].url.slice(0, manifest.artifacts[0].url.lastIndexOf('/'))}/standalone.json`, { signal: AbortSignal.timeout(30_000) });
    assert(response.ok && Buffer.from(await response.arrayBuffer()).equals(signed), 'Public standalone manifest differs');
    for (const artifact of manifest.artifacts) {
      const asset = await fetch(artifact.url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
      assert(asset.ok && Number(asset.headers.get('content-length')) === artifact.size, 'Public standalone archive is unavailable or has the wrong size');
    }
  });
  const staged = await measure('channel-staging', () => (adapters.stageChannel ?? stageStandaloneChannel)(manifest, signed, env));
  return { ...receipt, publication: 'standalone-staged', pagesCommit: staged.commit,
    ...(npmPublication ? { npmPublication } : {}), releaseUrl: release.html_url };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [source = '.', directory = 'build/release'] = process.argv.slice(2);
    const environment = { ...process.env };
    delete process.env.RELEASE_TAG_TOKEN;
    const result = await finalizeRelease(resolve(source), resolve(directory), environment);
    if (result.pagesCommit && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `pages_commit=${result.pagesCommit}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `${result.pagesCommit ? 'Published release assets and staged the channel for Pages deployment:' : 'Published'} palmagent@${result.version}\n\nCommit: ${result.commit}\n\nSHA-256: ${result.sha256}\n`);
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
