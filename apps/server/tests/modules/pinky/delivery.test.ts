import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { PinkyAction } from "@palmagent/shared";
import type { ExecutionCommandResult } from "@palmagent/shared/executions";
import { readReport } from "../../../src/modules/pinky/adapters/outbound/worker-report.js";
import { pinkyReferenceMessages } from "../../../src/modules/tasks/domain/pinky-handoff.js";
import { pinkyDecisions } from "../../../src/composition/pinky-decisions.js";
import { createPinkyWorkers } from "../../../src/composition/pinky-workers.js";
import { ResourceScope } from "../../../src/kernel/resource-scope.js";
import type { RunHandle, RunnerBackend } from "../../../src/modules/agents/api.js";
import { SqliteJournal } from "../../../src/modules/pinky/adapters/outbound/sqlite-journal.js";
import { PinkyJobs, type Assignment } from "../../../src/modules/pinky/adapters/outbound/sqlite-jobs.js";
import type { TaskService } from "../../../src/modules/tasks/application/use-cases/task-service.js";

function fixture(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "worker-delivery-"));
  const path = join(dir, "jobs.sqlite");
  let jobs = new PinkyJobs(path);
  t.after(() => { jobs.close(); rmSync(dir, { recursive: true, force: true }); });
  jobs.enqueue("room", "job", { brain: { requestKey: 4 }, request: "test" } as Assignment);
  jobs.claim("job");
  const responses: string[] = [];
  const service = { getTask: () => ({ origin: "pinky", status: "idle" }), pinkyLanguage: () => "ko",
    recordPinkyResponse: (_room: string, _key: string, text: string) => responses.push(text),
    deliverPinkyDecision: () => 5 } as unknown as TaskService;
  const receipts = new Map<string, ExecutionCommandResult>();
  const backend = { workerReceipt: (_execution: string, id: string) => receipts.get(id) } as unknown as RunnerBackend;
  const calls: string[] = [];
  let outcome: ExecutionCommandResult = "rejected";
  const workerCommand: RunHandle["workerCommand"] = async (id, input, accepted) => {
    calls.push(input.kind === "send" ? input.text : input.kind);
    accepted();
    receipts.set(id, outcome);
    return outcome === "accepted" ? "unknown" : outcome;
  };
  const handle = { workerCommand } as RunHandle;
  const start = () => pinkyDecisions(jobs, new Map([["job", handle]]), () => service, backend, () => {}, new AbortController().signal);
  const guide = (text: string): PinkyAction => ({ type: "guide", id: "job", messageId: text, text });
  return { calls, receipts, responses, guide, start, set: (value: ExecutionCommandResult) => { outcome = value; },
    jobs: () => jobs, restart: () => { jobs.close(); jobs = new PinkyJobs(path); return start(); } };
}

test("outbox survives replacement, preserves FIFO and stops on an uncertain write", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const f = fixture(t);
  const first = f.start();
  await first.act("room", f.guide("one"));
  await first.act("room", f.guide("two"));
  await assert.rejects(first.act("room", f.guide("one")));
  assert.deepEqual(f.calls, ["one"]);
  const next = f.restart();
  const [one, two] = f.jobs().deliveries();
  assert.equal(one.state, "retry");
  next.flush();
  assert.deepEqual(f.calls, ["one"]);
  t.mock.timers.tick(500);
  f.set("delivered");
  await next.flush(one.command);
  f.set("unknown");
  await assert.rejects(next.flush(two.command)!);
  assert.deepEqual(f.calls, ["one", "one", "two"]);
  assert.deepEqual(f.responses, ["one"]);
  const after = f.restart();
  after.flush();
  await assert.rejects(after.act("room", f.guide("two")));
  const [job] = after.activity("room").jobs;
  assert.equal(job.state, "running");
  assert.deepEqual(job.deliveries?.map(d => d.state), ["unconfirmed", "confirmed"]);
  assert.equal(job.deliveries?.[0].reason, "uncertain");
  assert.deepEqual(f.jobs().deliveries(), []);
});

test("reconcile an answer settled offline without resending or reopening the same async request", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const f = fixture(t);
  const worker = f.jobs().pending()[0];
  const first = f.start();
  const event = { taskId: "worker", kind: "question" as const, payload: { requestId: "async:call",
    questions: [{ id: "0", question: "Choose", options: [{ label: "A" }] }] } };
  first.observe(worker, event, 7);
  first.deliver(worker);
  const [prompt] = first.activity("room").jobs[0].prompts;
  const action = { type: "answer" as const, id: prompt.id, answers: [{ question: "", selected: ["A"] }] };
  await assert.rejects(first.act("other", action));
  await assert.rejects(first.act("room", { ...action, answers: [{ question: "", selected: ["B"] }] }));
  f.set("accepted");
  await first.act("room", action);
  const [pending] = f.jobs().deliveries();
  assert.equal(pending.state, "accepted");
  assert.deepEqual(f.responses, []);
  f.receipts.set(pending.command + ":1", "delivered");
  const next = f.restart();
  t.mock.timers.tick(1000);
  await next.flush(pending.command);
  next.observe(worker, event, 10);
  assert.deepEqual(next.activity("room").jobs[0].prompts, []);
  assert.deepEqual(f.responses, ["A"]);
  assert.deepEqual(f.calls, ["answer"]);
  await assert.rejects(next.act("room", action));
});

test("replacement checks pending receipts without sending again even if an accepted receipt disappears", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const f = fixture(t);
  f.set("accepted");
  await f.start().act("room", f.guide("one"));
  const [row] = f.jobs().deliveries();
  t.mock.timers.tick(1000);
  const restarted = f.restart();
  await restarted.flush(row.command);
  assert.deepEqual(f.calls, ["one"]);
  assert.equal(f.jobs().deliveries()[0].state, "accepted");
  f.receipts.clear();
  t.mock.timers.tick(1000);
  await assert.rejects(restarted.flush(row.command)!);
  assert.equal(restarted.activity("room").jobs[0].deliveries?.[0].state, "unconfirmed");
  assert.deepEqual(f.calls, ["one"]);
  assert.deepEqual(f.responses, []);
});

test("three definite rejections fail visibly and leave the next command deliverable", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const f = fixture(t);
  const controller = f.start();
  await controller.act("room", f.guide("fail"));
  const [row] = f.jobs().deliveries();
  t.mock.timers.tick(500);
  await controller.flush(row.command);
  t.mock.timers.tick(1000);
  await assert.rejects(controller.flush(row.command)!);
  const [failed] = controller.activity("room").jobs[0].deliveries!;
  assert.equal(failed.state, "failed");
  assert.equal(failed.attempts, 3);
  assert.equal(failed.reason, "rejected");
  f.set("delivered");
  await controller.act("room", f.guide("next"));
  assert.deepEqual(f.responses, ["next"]);
});

test("worker reports survive replacement and only optional paragraphs can be omitted", async t => {
  const dir = mkdtempSync(join(tmpdir(), "worker-report-"));
  const resources = new ResourceScope(), initial = new ResourceScope();
  t.after(async () => { await initial.close(); await resources.close(); rmSync(dir, { recursive: true, force: true }); });
  const jobs = new PinkyJobs(join(dir, "pinky", "jobs.sqlite"));
  resources.defer(() => jobs.close());
  const answer = "파랑 C123";
  const url = "https://example.org/results/42";
  const warning = "قبل النشر، احتفظ بنسخة ثانية.";
  const rollback = "Une marche en arrière\n\n    restore previous";
  const base = { pinkyReport: 2, status: "completed", result: "検査終了", unfinished: [],
    warnings: [], rollback: [], links: [], details: ["A", "B"] };
  const report = (fields: object = {}) => JSON.stringify({ ...base, ...fields });
  const important = report({ warnings: [warning], rollback: [rollback], links: ["[成果](" + url + ")", "[PDF](<./result file.pdf>)"] });
  const outputs: Record<string, string> = {
    omitted: important, reported: report({ pinkyReport: 1, choices: [answer] }),
    failed: report({ status: "failed", result: "Le feu reste rouge." }),
    partial: report({ unfinished: ["La dernière case reste blanche."] }),
    legacy: "🍂 " + url, broken: '{"pinkyReport":2,"status":',
    repaired: report({ details: ["", " ", null, 8, { nested: 1 }, "Kept"] }),
    long: report({ warnings: ["x".repeat(9000)], links: [url] }),
    isolated: report({ warnings: [warning, 3, rollback] }), invalid: report({ warnings: warning }), unknown: report({ pinkyReport: 3 }),
    duplicate: report().replace('"warnings":[]', '"warnings":["!"],"warnings":[]'),
    truncated: report({ result: "🌕".repeat(9000) }), offline: report(), replay: report(),
    badIndex: report(), altered: important, misplaced: report({ details: [url] }),
    transport: important, lost: important,
  };
  const replies = new Map<string, { text: string; original: string }>();
  let recorded = false;
  const receipt = { eventId: 6, questionId: "omitted:1", question: "Code?", answer: answer + "\nNote", selected: [answer] };
  const service = {
    getTask: () => ({ origin: "pinky", status: "idle" }),
    capturePinkyWorkerOutputs() {},
    recordPinkyResponse() { recorded = true; },
    pinkyWorkerAnswers: (_room: string, job: string) => job === "omitted" && recorded
      ? [receipt, { ...receipt }, { ...receipt, questionId: "other:1", eventId: 7, selected: ["foreign"] }] : [],
    deliverPinkyWorker(_room: string, job: string, _key: number, text: string, choices: string) {
      replies.set(job, { text: choices + text, original: jobs.result("room", job)!.original });
      return replies.size + 10;
    },
  } as unknown as TaskService;
  const backend: RunnerBackend = {
    listLive: async () => [], workerReceipt: () => "delivered",
    agentRunner: agent => ({ agent, start({ taskId }, emit) {
      const id = taskId.slice("pinky-worker-".length);
      if (id !== "lost") emit({ taskId, kind: "result", payload: { is_error: id === "transport", result: outputs[id] } });
      return { done: Promise.resolve() } as RunHandle;
    } }),
  };
  for (const id of Object.keys(outputs)) {
    jobs.enqueue("room", id, {
      brain: { provider: "codex", home: dir, index: join(dir, "index.json"), requestKey: 1, history: [] },
      agent: "codex", cwd: dir, request: "Check", assignment: "Check",
    });
  }
  createPinkyWorkers(dir, service, backend, initial).drain();
  // Completion races an answer whose receipt is still pending reconciliation.
  jobs.queueDelivery("omitted", "omitted:1", "command", { action: { type: "answer", id: "omitted:1", answers: [] },
    request: "async:call", response: { key: "omitted:1", text: answer } });
  jobs.deliveryState("command", "sending");
  jobs.deliveryState("command", "accepted");
  await t.waitFor(() => assert.ok(jobs.pending().every(job => job.state === "report")));
  await initial.close();
  const outcomes = new Map(jobs.pending().map(job => [job.id, job.outcome]));
  assert.equal(outcomes.get("failed"), "failed");
  assert.equal(outcomes.get("partial"), "incomplete");
  for (const id of ["legacy", "invalid", "unknown", "duplicate", "truncated", "lost", "isolated", "broken", "transport"]) assert.equal(outcomes.get(id), "unconfirmed");

  const journal = new SqliteJournal(join(dir, "pinky", "brain.sqlite"));
  const turn = { roomId: "room", eventId: "result:replay", event: { type: "worker_result" as const,
    jobId: "replay", outcome: "completed" as const, summary: base.result, details: base.details } };
  journal.admit(turn);
  journal.decide(turn, 0, { type: "reply", message: "[1]" });
  journal.close();
  const workers = createPinkyWorkers(dir, service, backend, resources, () => ({
    async think({ event }) {
      if (event.type !== "worker_result" || event.jobId === "offline") throw new Error("Unavailable");
      const message = event.jobId === "altered" ? "All done " + url + "0" : event.jobId === "badIndex" ? "[2]" : "[]";
      return { type: "reply", message };
    },
  }));
  workers.drain();
  assert.equal(recorded, true);
  workers.drain();
  await t.waitFor(() => assert.equal(replies.size, Object.keys(outputs).length));
  const message = (id: string) => replies.get(id)!.text;
  for (const value of [answer, warning, rollback, url, "./result file.pdf"]) assert.ok(message("omitted").includes(value));
  assert.equal(message("omitted").split(answer).length - 1, 1, "replaying one receipt cannot repeat its selection");
  assert.doesNotMatch(message("omitted"), /Note|foreign/);
  assert.ok(!message("omitted").endsWith("B"));
  assert.ok(replies.get("omitted")!.original.endsWith("A\n\nB"));
  assert.ok(!message("reported").includes(answer), "a worker cannot invent a selection without a receipt");
  assert.ok(!replies.get("reported")!.original.includes(answer));
  assert.equal(message("replay"), "検査終了\n\nB");
  assert.equal(readReport("retained", outputs.legacy, false, "succeeded", true).outcome, "completed");
  assert.equal(message("repaired"), base.result);
  assert.deepEqual(jobs.result("room", "repaired")?.details, ["Kept"]);
  assert.equal(jobs.result("room", "repaired")?.quality, "repaired");
  assert.equal(jobs.result("room", "isolated")?.quality, "partial");
  assert.equal(jobs.result("room", "transport")?.execution, "failed");
  assert.equal(jobs.result("room", "transport")?.quality, "valid");
  assert.equal(jobs.result("room", "failed")?.execution, "succeeded");
  assert.equal(jobs.result("room", "failed")?.outcome, "failed");
  assert.equal(jobs.result("room", "partial")?.outcome, "incomplete");
  for (const id of ["failed", "partial", "offline", "badIndex", "altered", "misplaced"])
    assert.equal(message(id), replies.get(id)!.original);
  assert.ok(message("partial").includes("La dernière case reste blanche."));
  assert.ok(message("failed").includes("Le feu reste rouge."));
  for (const id of ["invalid", "unknown", "duplicate", "truncated", "legacy", "broken", "transport", "lost"]) {
    assert.doesNotMatch(message(id), /pinkyReport|🌕|🍂/);
    assert.match(message(id), /unconfirmed/);
  }
  for (const value of [base.result, warning, rollback]) assert.ok(message("isolated").includes(value));
  assert.ok(message("invalid").includes(base.result));
  const record = jobs.result("room", "long")!;
  assert.equal(record.version, 2);
  assert.equal(record.delivery, "delivered");
  assert.equal(record.messageId, "pinky-note:worker:long");
  assert.equal(record.original.endsWith("A\n\nB"), true);
  assert.deepEqual(jobs.result("room", record.messageKey!), record);
  assert.equal(jobs.result("another", "long"), undefined);
  assert.equal(jobs.result("another", record.messageKey!), undefined);
  const [reference] = pinkyReferenceMessages([{ role: "assistant", key: record.messageKey!, text: "short", jobId: "long" }],
    id => jobs.result("room", id));
  assert.equal(reference.text, record.required);
  assert.ok(reference.text.startsWith(base.result) && reference.text.endsWith(url));
  jobs.delivered("long", "changed", 500);
  assert.deepEqual(jobs.result("room", "long"), record);
  const decode = (raw: string) => readReport("job", raw, false, "succeeded");
  assert.equal(decode(report({ details: undefined })).outcome, "completed");
  assert.equal(decode(report({ result: "   " })).outcome, "unconfirmed");
  assert.equal(decode(report({ warnings: undefined })).outcome, "unconfirmed");
  assert.equal(decode(report({ status: "other" })).outcome, "unconfirmed");
  assert.deepEqual(decode(report().replace('"status":', '"stat\\u0075s":"failed","status":')).issues, ["duplicate"]);
});
