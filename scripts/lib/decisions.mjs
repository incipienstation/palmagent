import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const transitions = new Map([
  ['Proposed', ['Accepted', 'Withdrawn']],
  ['Accepted', ['Superseded', 'Deprecated']],
  ['Withdrawn', []], ['Superseded', []], ['Deprecated', []],
]);
const adopted = new Set(['Accepted', 'Superseded', 'Deprecated']);
const metadata = new Set(['Date', 'Status', 'Implementation', 'Review question', 'Approved by', 'Approval',
  'Adopted via', 'Implementation review', 'Reviewed', 'Closed by', 'Closure', 'Supersedes', 'Superseded by']);
const recordFile = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const decisionLink = /^\[(\d{4})\]\(([^)]+)\)$/;
const maintainer = /^@[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const evidence = /^\[(\d{4}-\d\d-\d\d)\]\(https:\/\/github\.com\/incipienstation\/palmagent\/(?:issues\/[1-9]\d*#issuecomment-\d+|pull\/[1-9]\d*#(?:pullrequestreview-|issuecomment-|discussion_r)\d+)\)$/;
const adoptionLink = /^\[#([1-9]\d*)\]\(https:\/\/github\.com\/incipienstation\/palmagent\/pull\/\1\) on \[(\d{4}-\d\d-\d\d)\]\(https:\/\/github\.com\/incipienstation\/palmagent\/commit\/([a-f0-9]{40})\)$/;
const reviewLink = /^\[([^\]]+)\]\(https:\/\/github\.com\/incipienstation\/palmagent\/blob\/([a-f0-9]{40})\/([\w./-]+)(?:#L\d+(?:-L\d+)?)?\)$/;

function validDate(value) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

function indexRows(markdown) {
  const sections = markdown.split(/^## Index\r?$/m);
  if (sections.length !== 2) return [];
  const section = sections[1].split(/^## /m)[0];
  return section.trim().split(/\r?\n/).map(line => line.trim());
}

// Metadata belongs to the opening list. Examples and quotations later in the
// document cannot establish adoption, reset the review date or create a link.
function parseRecord(source, file, today, errors) {
  const text = source.read(file);
  const [heading, ...lines] = text.split(/^## /m)[0].trim().split(/\r?\n/);
  const id = file.slice(0, 4);
  const fail = message => errors.push(`${file}: ${message}`);
  if (id === '0000' || !heading.startsWith(`# ${id}. `) || !heading.slice(8).trim()) {
    fail('expected a numbered title matching the filename');
  }
  const fields = new Map();
  for (const line of lines.filter(line => line.trim())) {
    const match = /^- ([A-Za-z ]+):\s*(.*)$/.exec(line);
    if (!match || !metadata.has(match[1]) || fields.has(match[1])) {
      fail('unknown, malformed or duplicate metadata');
      continue;
    }
    fields.set(match[1], match[2].trim());
  }
  const status = fields.get('Status');
  const date = fields.get('Date');
  const implementation = fields.get('Implementation');
  if (!transitions.has(status)) fail('unknown decision status');
  if (!validDate(date) || date > today) fail('invalid decision date');
  if (!['Planned', 'Partial', 'Implemented', 'Deferred'].includes(implementation)) fail('invalid implementation stage');

  function confirm(field, actor) {
    const when = evidence.exec(fields.get(field))?.[1];
    if (!validDate(when) || when < date || when > today || (actor && !maintainer.test(fields.get(actor) ?? ''))) {
      fail(`${field} requires ${actor ? 'a maintainer and ' : ''}dated issue or review evidence`);
    }
    return when;
  }
  const references = text.split(/^## References\r?$/m)[1]?.split(/^## /m)[0] ?? '';
  const implementationLinks = references.match(/^- Implementation PRs: (.+)$/m)?.[1] ?? '';
  const prLink = /\[#([1-9]\d*)\]\(https:\/\/github\.com\/incipienstation\/palmagent\/pull\/\1\)/g;
  const prs = [...implementationLinks.matchAll(prLink)].map(m => m[1]);
  const tests = references.match(/^- Tests: (.+)$/m)?.[1] ?? '';

  const reviewed = fields.has('Reviewed') ? confirm('Reviewed') : date;
  const explicit = fields.has('Approval') || fields.has('Approved by');
  const viaImplementation = fields.has('Adopted via') || fields.has('Implementation review');
  let adoption, acceptedOn;
  if (!adopted.has(status)) {
    if (explicit || viaImplementation) fail('unaccepted decision has adoption metadata');
  } else if (viaImplementation) {
    if (explicit) fail('keep explicit approval separate from implementation adoption');
    const [, pr, when, sha] = adoptionLink.exec(fields.get('Adopted via')) ?? [];
    const [, finding, snapshot, path] = reviewLink.exec(fields.get('Implementation review')) ?? [];
    if (implementation !== 'Implemented') fail('implementation adoption requires Implemented delivery');
    if (!prs.includes(pr) || !validDate(when) || when < date || when > today) {
      fail('Adopted via requires a listed implementation PR and its dated squash commit');
    } else if (!finding?.trim() || path.includes('..')) {
      fail('Implementation review requires a finding linked to a pinned repository file');
    } else {
      adoption = { pr, when, sha, snapshot, path };
      acceptedOn = when;
    }
  } else if (explicit) {
    acceptedOn = confirm('Approval', 'Approved by');
  } else {
    fail('adoption requires explicit approval or a reviewed, merged implementation');
  }
  if (status === 'Withdrawn' || status === 'Deprecated') {
    const closure = confirm('Closure', 'Closed by');
    if (acceptedOn && closure < acceptedOn) fail('closure precedes adoption');
  } else if (fields.has('Closure') || fields.has('Closed by')) fail('unexpected closure metadata');

  const successor = fields.get('Superseded by');
  const predecessors = fields.get('Supersedes')?.split(/,\s*/) ?? [];
  if (status === 'Superseded' ? !successor : fields.has('Superseded by')) fail('only Superseded records require a successor');
  if (predecessors.length && (!adopted.has(status) || new Set(predecessors).size !== predecessors.length)) {
    fail('only adopted decisions can replace distinct predecessors');
  }

  const delivered = ['Implemented', 'Partial'].includes(implementation);
  const warnings = [];
  if (status === 'Proposed') {
    if (delivered || prs.length) warnings.push('implementation recorded while still Proposed');
    if (Date.parse(today) - Date.parse(reviewed) >= 30 * 86_400_000) warnings.push('no review for at least 30 days');
  }
  if (status === 'Proposed' || status === 'Accepted' || delivered) {
    if (!prs.length) warnings.push('missing implementation PR');
    const paths = [...tests.matchAll(/\[[^\]]+\]\(\.\.\/\.\.\/([\w./-]+)\)/g)].map(m => m[1]);
    if (!paths.some(path => !path.includes('..') && /(?:^|\/)tests?\/|[.](?:spec|test)\./.test(path)
      && source.hasTest(path))) warnings.push('missing test evidence');
  }
  return { id, file, title: heading.slice(2), date, status, implementation, reviewed, successor, predecessors,
    question: fields.get('Review question'), adoption, prs, tests, warnings };
}

export function inspectDecisions(dir, { today = new Date().toISOString().slice(0, 10), baseIndex, source } = {}) {
  source ??= {
    entries: readdirSync(dir, { withFileTypes: true }),
    read: file => readFileSync(join(dir, file), 'utf8'),
    hasTest: path => statSync(join(dir, '../..', path), { throwIfNoEntry: false })?.isFile(),
  };
  const errors = [];
  const records = new Map();
  const expected = ['| Record | Status | Date |', '| --- | --- | --- |'];
  for (const entry of source.entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const file = entry.name;
    if (!entry.isFile()) { errors.push('expected regular files in docs/decisions'); continue; }
    if (file === 'README.md') continue;
    if (!recordFile.test(file)) { errors.push('expected NNNN-kebab-case.md in docs/decisions'); continue; }
    const record = parseRecord(source, file, today, errors);
    if (records.has(record.id)) errors.push(`${file}: duplicate ADR number`);
    records.set(record.id, record);
    expected.push(`| [${record.title}](${file}) | ${record.status} | ${record.date} |`);
  }
  const index = indexRows(source.read('README.md'));
  if (!records.size) errors.push('README.md: expected at least one ADR');
  const mismatch = expected.findIndex((row, i) => row !== index[i]);
  if (mismatch >= 0 || expected.length !== index.length) {
    const row = mismatch >= 0 ? mismatch + 1 : expected.length + 1;
    errors.push(`README.md: index must list records in order with matching title, path, status and date (row ${row})`);
  }

  const resolve = value => records.get(decisionLink.exec(value)?.[1]);
  // A delayed update can document both adoption and replacement together.
  // The paired links and both squash commits still have to pass validation.
  function historicalReplacement(record) {
    if (record.status !== 'Superseded' || !record.adoption) return false;
    const next = resolve(record.successor);
    return next?.status === 'Accepted' && next.adoption && next.adoption.sha !== record.adoption.sha
      && next.adoption.pr !== record.adoption.pr && next.adoption.when >= record.adoption.when;
  }

  // Historical index rows predate the date column. Compare the identities and
  // states on the PR base so deleting or reopening a decision cannot hide it.
  if (baseIndex) {
    for (const row of indexRows(baseIndex).slice(2)) {
      const match = /^\| \[(\d{4})\..+\]\([^)]+\) \| (\w+) \|/.exec(row);
      if (!match) { errors.push('README.md: unreadable base index row'); continue; }
      const [, id, previous] = match;
      const record = records.get(id);
      if (!record) errors.push(`README.md: cannot remove ADR ${id}`);
      else if (previous !== record.status && !transitions.get(previous)?.includes(record.status)
        && !(previous === 'Proposed' && historicalReplacement(record))) {
        errors.push(`${record.file}: invalid status transition from ${previous}`);
      }
    }
  }

  // A higher number on every forward edge rules out self-links and cycles.
  const link = record => `[${record.id}](${record.file})`;
  for (const record of records.values()) {
    if (record.successor) {
      const next = resolve(record.successor);
      if (!next || link(next) !== record.successor || next.id <= record.id || !adopted.has(next.status)
        || !next.predecessors.includes(link(record))) errors.push(`${record.file}: invalid or unpaired Superseded by link`);
    }
    for (const value of record.predecessors) {
      const old = resolve(value);
      if (!old || link(old) !== value || old.status !== 'Superseded' || old.successor !== link(record)) {
        errors.push(`${record.file}: invalid or unpaired Supersedes link`);
      }
    }
  }
  return { errors, records: [...records.values()], index: expected.join('\n') };
}
