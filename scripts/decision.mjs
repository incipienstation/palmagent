#!/usr/bin/env node
// Write only proposal scaffolding and the derived table. Decision text and status stay author-owned.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectDecisions } from './lib/decisions.mjs';

const usage = 'Usage: node scripts/decision.mjs index | propose <slug> --title <title> [--date YYYY-MM-DD]';
try {
  const { positionals, values: { title, date, help } } = parseArgs({
    allowPositionals: true, options: { title: { type: 'string' }, date: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (help) { console.log(usage); process.exit(0); }
  const [action, slug] = positionals;
  const dir = join(import.meta.dirname, '../docs/decisions');
  const path = join(dir, 'README.md');
  const guide = readFileSync(path, 'utf8');
  const table = /^## Index\n\n(\| Record \| Status \| Date \|\n\| --- \| --- \| --- \|(?:\n\| \[\d{4}\. [^\n|]+\]\([^)]+\) \| \w+ \| [\d-]+ \|)+)\n\n(?=## )/m.exec(guide);
  if (!table) throw new Error('Unexpected index layout. Review README.md before regenerating.');
  const { records, errors, index } = inspectDecisions(dir);
  const blockers = errors.filter(error => action !== 'index' || !error.startsWith('README.md: index must list'));
  if (blockers.length) throw new Error(blockers.join('\n'));
  const ids = new Set(records.map(record => record.id));
  if ([...table[1].matchAll(/\| \[(\d{4})\./g)].some(([, id]) => !ids.has(id))) {
    throw new Error('Index refers to missing records. Restore them before syncing.');
  }
  let next = index, file;
  if (action === 'propose') {
    const today = new Date().toISOString().slice(0, 10), when = date ?? today;
    const template = /^```markdown\n(# NNNN\. Decision title\n[\s\S]+?)^```$/m.exec(guide)?.[1];
    if (!template || positionals.length !== 2 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
        || !title?.trim() || /[\r\n|[\]]/.test(title) || !/^\d{4}-\d\d-\d\d$/.test(when)
        || !Number.isFinite(Date.parse(when)) || new Date(when).toISOString().slice(0, 10) !== when || when > today) {
      throw new Error(usage);
    }
    const id = String(Number(records.at(-1).id) + 1).padStart(4, '0');
    if (id.length !== 4 || records.some(record => record.file.slice(5) === `${slug}.md`)) {
      throw new Error('No free number or slug already in use.');
    }
    file = `${id}-${slug}.md`;
    const heading = `${id}. ${title.trim()}`;
    const body = template.replace('YYYY-MM-DD', when).replace('NNNN. Decision title', () => heading);
    next += `\n| [${heading}](${file}) | Proposed | ${when} |`;
    writeFileSync(join(dir, file), body, { flag: 'wx' });
  } else if (action !== 'index' || positionals.length !== 1 || title !== undefined || date !== undefined) throw new Error(usage);
  if (next !== table[1]) writeFileSync(path, guide.replace(table[1], () => next));
  console.log(file ? `Created docs/decisions/${file} and index entry.` : 'Decision index in sync.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
