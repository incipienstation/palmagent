import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { PinkyAction } from "@palmagent/shared";
import type { ExecutionCommandResult } from "@palmagent/shared/executions";
import { pinkyDecisions } from "../../../src/composition/pinky-decisions.js";
import type { RunHandle, RunnerBackend } from "../../../src/modules/agents/api.js";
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
