#!/usr/bin/env node
// Canonical operator skill bodies and shared references are copied verbatim into
// both plugin packages. Real files keep each installed plugin self-contained.
// Generate portable and compatibility manifests alongside the distributed skills.
import {
  readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync,
} from 'node:fs';
import { DISTRIBUTION } from './lib/product.mjs';
import { validateRepositorySkills } from './lib/repository-skills.mjs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function sharedFiles(base) {
  const directory = join(base, '.shared');
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).map((entry) => {
    if (!entry.isFile() || entry.name === 'SKILL.md') {
      throw new Error('skills/.shared must contain supporting files only, without SKILL.md');
    }
    return join('.shared', entry.name);
  });
}

export function syncPluginManifests(root, { check = false } = {}) {
  const portable = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));
  const { $schema, extensions, ...metadata } = portable;
  if ($schema !== DISTRIBUTION.agentPluginSchema || metadata.name !== 'palmagent') {
    throw new Error('Expected a Palmagent Agent Plugins 1.0.0 manifest');
  }
  const codex = 'plugins/codex/plugins/palmagent';
  const claude = 'plugins/claude';
  const outputs = [
    [join(codex, 'plugin.json'), portable],
    [join(claude, 'plugin.json'), portable],
    [join(codex, '.codex-plugin/plugin.json'), { ...metadata, skills: './skills/', ...extensions['com.openai'] }],
    [join(claude, '.claude-plugin/plugin.json'), metadata],
  ];
  const drift = [];
  for (const [path, data] of outputs) {
    const destination = join(root, path);
    const content = JSON.stringify(data, null, 2) + '\n';
    if (check) {
      if (!existsSync(destination) || readFileSync(destination, 'utf8') !== content) drift.push(path);
    } else {
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, content);
    }
  }
  return drift;
}

export function syncSkills(root, { check = false } = {}) {
  const canonical = join(root, 'skills');
  const targets = [join(root, 'plugins/claude/skills'), join(root, 'plugins/codex/plugins/palmagent/skills')];
  const hasSkill = (base, name) => existsSync(join(base, name, 'SKILL.md'));
  const names = existsSync(canonical)
    ? readdirSync(canonical).filter((name) => name !== '.shared' && hasSkill(canonical, name))
    : [];
  if (!names.length) throw new Error('no canonical skills found under skills/<name>/SKILL.md');

  // Runtime contracts are projected into each standalone operator package.
  const contracts = new Map(['ingress-policy.json'].map(name => [join('.shared', name), join(root, 'packages/shared/src', name)])
    .filter(([, source]) => existsSync(source)));
  const shared = [...new Set([...sharedFiles(canonical), ...contracts.keys()])];
  // Inventory before writes so invalid supporting entries cannot cause a partial sync.
  const inventories = targets.map(sharedFiles);
  const files = [...names.map((name) => join(name, 'SKILL.md')), ...shared];
  const drift = [];
  for (const file of files) {
    const source = readFileSync(contracts.get(file) ?? join(canonical, file));
    for (const base of contracts.has(file) ? [canonical, ...targets] : targets) {
      const destination = join(base, file);
      if (check) {
        if (!existsSync(destination) || !readFileSync(destination).equals(source)) {
          drift.push(relative(root, destination));
        }
      } else {
        mkdirSync(dirname(destination), { recursive: true });
        writeFileSync(destination, source);
      }
    }
  }

  for (const [index, base] of targets.entries()) {
    // Only .shared is fully managed: remove obsolete helper copies, never platform wrappers.
    for (const file of inventories[index]) {
      if (shared.includes(file)) continue;
      const destination = join(base, file);
      if (check) drift.push(`${relative(root, destination)} (no canonical source)`);
      else rmSync(destination);
    }
    if (check && existsSync(base)) {
      for (const name of readdirSync(base)) {
        if (hasSkill(base, name) && !names.includes(name)) {
          drift.push(`${relative(root, join(base, name, 'SKILL.md'))} (no canonical source)`);
        }
      }
    }
  }
  const metadata = join(root, 'packages/shared/src/agent-compatibility.json');
  if (existsSync(metadata)) {
    const source = readFileSync(metadata);
    for (const base of targets) {
      const destination = join(dirname(base), 'agent-compatibility.json');
      if (check) {
        if (!existsSync(destination) || !readFileSync(destination).equals(source)) drift.push(relative(root, destination));
      } else writeFileSync(destination, source);
    }
  }
  return { skillCount: names.length, sharedCount: shared.length, drift };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const usage = 'Usage: node scripts/sync-skills.mjs [--check | --link]';
    if (process.argv[2] === '--help') {
      console.log(`${usage}\nSync operator packages, --check for drift, or --link missing repository skill symlinks.`);
      process.exit(0);
    }
    if (process.argv.length > 3 || (process.argv.length === 3 && !['--check', '--link'].includes(process.argv[2]))) {
      throw new Error(usage);
    }
    const check = process.argv.includes('--check');
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    if (process.argv.includes('--link')) {
      const errors = validateRepositorySkills(root, { linkMissing: true });
      if (errors.length) throw new Error(errors.join('\n'));
      console.log('Repository skill links ready.');
      process.exit(0);
    }
    const result = syncSkills(root, { check });
    result.drift.push(...syncPluginManifests(root, { check }));
    if (result.drift.length) {
      console.error('✗ operator package out of sync (run: node scripts/sync-skills.mjs):');
      for (const path of result.drift) console.error(`  - ${path}`);
      process.exitCode = 1;
    } else {
      console.log(`✓ ${check ? 'in sync' : 'synced'}: ${result.skillCount} skills + ${result.sharedCount} shared files × 2 platform trees`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
