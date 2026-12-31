import { BRANDING, DISTRIBUTION } from './product.mjs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const retryDelays = [1000, 2000, 4000];
const pause = (milliseconds) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);

function transientReadFailure(error) {
  const stderr = error.stderr?.toString() ?? '';
  const status = /\(HTTP (\d{3})\)/.exec(stderr)?.[1];
  if (status) return ['429', '500', '502', '503', '504'].includes(status);
  return ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(error.code)
    || /connection reset by peer|connection refused|i\/o timeout|TLS handshake timeout|unexpected EOF|temporary failure in name resolution|network is unreachable/i.test(stderr);
}

export function github(repository, path, { method = 'GET', body, binary = false } = {}, {
  execute = execFileSync, sleep = pause, warn = console.warn, token,
} = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid GitHub repository');
  const args = ['api', `repos/${repository}/${path}`, '--method', method];
  if (binary) args.push('-H', 'Accept: application/octet-stream');
  if (body !== undefined) args.push('--input', '-');
  let result;
  for (let attempt = 0; ; attempt++) {
    try {
      result = execute('gh', args, { input: body === undefined ? undefined : JSON.stringify(body),
        ...(token ? { env: { ...process.env, GH_TOKEN: token } } : {}),
        encoding: binary ? undefined : 'utf8', maxBuffer: (binary ? 512 : 128) * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
        ...(method === 'GET' ? { timeout: 60000, killSignal: 'SIGKILL' } : {}) });
      break;
    } catch (error) {
      // Mutations may have succeeded even when their response was lost. Only
      // repeat reads, and never turn authorization or validation failures into retries.
      if (method !== 'GET' || attempt >= retryDelays.length || !transientReadFailure(error)) throw error;
      warn(`Transient GitHub read failure; retrying (${attempt + 2}/${retryDelays.length + 1}).`);
      sleep(retryDelays[attempt]);
    }
  }
  // Malformed JSON is evidence to inspect, not a transport failure to retry.
  return binary ? result : result.trim() ? JSON.parse(result) : null;
}

export function githubPages(repository, path, field) {
  const result = [];
  for (let page = 1; ; page++) {
    const value = github(repository, `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    const entries = field ? value[field] : value;
    if (!Array.isArray(entries)) throw new Error('Unexpected GitHub list response');
    result.push(...entries);
    if (entries.length < 100) return result;
  }
}

export async function registryMetadata(request = fetch) {
  // Publication decisions must not reuse a cached pre-upload packument. A unique
  // read URL also avoids extending negative visibility during bounded polling.
  const response = await request(`${DISTRIBUTION.npmRegistry}/${BRANDING.packageName}?validation=${randomUUID()}`, {
    signal: AbortSignal.timeout(30000), cache: 'no-store',
  });
  if (response.status === 404) return { versions: {}, 'dist-tags': {} };
  if (!response.ok) throw new Error('npm metadata lookup failed');
  const result = await response.json();
  if (!result.versions || !result['dist-tags']) throw new Error('Malformed npm metadata');
  return result;
}

export async function registryTarball(metadata, request = fetch) {
  const url = new URL(metadata.dist?.tarball);
  if (url.origin !== 'https://registry.npmjs.org') throw new Error('Unexpected npm tarball origin');
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('npm tarball download failed');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 128 * 1024 * 1024) throw new Error('npm tarball exceeds size limit');
  return bytes;
}

export const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
