// Follow one trusted dispatch. A disconnected client can resume without scheduling another merge.
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { command, reportFailure } from './lib/task-command.mjs';

const usage = 'Usage: node scripts/queue-develop.mjs <PR> <verified-head> [pinned-base] [--resume run-id]';
const sha = value => /^[a-f0-9]{40}$/.test(value);
const api = (path, args = [], options) =>
  JSON.parse(command('gh', ['api', 'repos/{owner}/{repo}/' + path, ...args], options));

let hint;
try {
  const { values: { resume, help }, positionals } = parseArgs({
    allowPositionals: true, options: { resume: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (help) { console.log(usage); process.exit(0); }
  const [pr, head, base] = positionals;
  if (positionals.length > 3 || !/^[1-9]\d*$/.test(pr) || !sha(head) || (base !== undefined && !sha(base))
      || (resume !== undefined && !/^[1-9]\d*$/.test(resume))) throw new Error(usage);
  let id = resume;
  if (!id) {
    hint = 'Inspect Actions before retrying the dispatch.';
    const result = api('actions/workflows/merge-develop.yml/dispatches', [
      '--method', 'POST', '-H', 'X-GitHub-Api-Version: 2026-03-10', '--input', '-',
    ], { input: JSON.stringify({ ref: 'develop', inputs: { pr, head, base: base ?? '' } }) });
    id = result.workflow_run_id;
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Dispatch returned no run ID.');
    console.log(`Queued #${pr} ${result.html_url}`);
  }
  hint = `Resume with --resume ${id}.`;
  for (;;) {
    const run = api(`actions/runs/${id}`);
    if (String(run.id) !== String(id) || run.event !== 'workflow_dispatch' || run.head_branch !== 'develop'
        || run.path !== '.github/workflows/merge-develop.yml' || run.display_title !== `Merge PR ${pr} at ${head}`) {
      hint = '';
      throw new Error(`Run ${id} does not match the requested queue, PR and head.`);
    }
    if (run.status === 'completed') {
      if (run.conclusion !== 'success') {
        hint = '';
        throw new Error(`Queue ${run.conclusion ?? 'inconclusive'} for #${pr} at ${run.html_url}`);
      }
      break;
    }
    await wait(15_000);
  }
  const merged = api(`pulls/${pr}`);
  if (!merged.merged || merged.base?.ref !== 'develop' || !sha(merged.head?.sha) || !sha(merged.merge_commit_sha)) {
    throw new Error(`Cannot confirm merge of #${pr} into develop.`);
  }
  const changed = merged.head.sha === head ? '' : ` (queue head ${merged.head.sha})`;
  console.log(`Merged #${pr} ${merged.merge_commit_sha}${changed}`);
} catch (error) {
  reportFailure(error, hint);
}
