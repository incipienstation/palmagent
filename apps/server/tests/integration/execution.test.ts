import { installScheduler } from "../support/task-api.js";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { ChildProcHandle, InProcessBackend } from "../../src/modules/agents/adapters/outbound/inproc-backend.js";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { ExecutionStore } from "../../src/modules/agents/adapters/outbound/execution-store.js";
import { admitExecutions } from "../../src/modules/agents/adapters/outbound/execution-launch.js";
import { ExecutionBackend } from "../../src/modules/agents/adapters/outbound/execution-client.js";
import { drainExecutionCommands } from "../../src/modules/agents/adapters/outbound/execution-commands.js";
import { ExecutionPersistence } from "../../src/modules/agents/adapters/outbound/execution-persistence.js";
import { watchExecutions, notifyExecutionCommands } from "../../src/modules/agents/adapters/outbound/execution-wake.js";
import type { RawEvent } from "../../src/modules/agents/domain/execution.js";
import type { ExecutionStart } from "@palmagent/shared/executions";

const until = async (check: () => boolean, label: string) => {
  for (let n = 0; n < 400; n++) { if (check()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`Timed out: ${label}`);
};
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "palmagent-executions-"));
  const store = new ExecutionStore(join(root, "executions"));
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, store };
}
const request = (taskId: string): ExecutionStart => ({ taskId, agent: "codex", cwd: `/tmp/${taskId}`, prompt: "Fixture" });

test("launch reconciliation reads only candidates and retries uncertain launches without duplicating in-flight work", async t => {
  const { store } = fixture(t);
  for (const state of ["finished", "lost"] as const) {
    const record = store.reserve(request(state), "/opt/releases/one", process.execPath);
    store.finish(record.id, state === "lost");
  }
  const running = store.reserve(request("running"), "/opt/releases/one", process.execPath);
  store.admit(1); store.claim(running.id);
  const input = { ...request("starting"), messageId: "with-file", images: [
    { mediaType: "application/octet-stream", data: "AGFiYw==", file: { name: "notes.bin" } },
  ] };
  const starting = store.reserve(input, "/opt/releases/one", process.execPath);
  assert.deepEqual(starting.args, input);
  const body = store.db.prepare("SELECT body FROM launch_inputs WHERE execution=?").pluck().get(starting.id) as string;
  assert(!body.includes(input.images[0].data));
  assert(!body.includes(store.directory));
  assert.equal(store.get(starting.id, false).args.images, undefined, "admission updates only a small descriptor");
  store.admit(2);
  store.reserve(request("queued"), "/opt/releases/one", process.execPath);
  // A reopened client must recover an existing reservation, not just newly admitted rows.
  const client = new ExecutionStore(store.directory);
  t.after(() => client.close());
  client.sweepFiles();
  assert.equal(client.reserve(input, starting.release, process.execPath).id, starting.id);
  assert.throws(() => client.reserve({ ...input, images: [{ ...input.images[0], data: "AQ==" }] },
    starting.release, process.execPath), /already owns/);
  const reads = t.mock.method(client, "get");
  let now = 10_000, attempts = 0;
  t.mock.method(Date, "now", () => now);
  let resolveLaunch!: () => void;
  const pending = new Promise<void>(resolve => { resolveLaunch = resolve; });
  const launch = (record: ReturnType<ExecutionStore["get"]>) => {
    assert.equal(record.id, starting.id);
    assert.equal(record.args.images, undefined, "launch polling never hydrates file bytes");
    attempts++;
    if (attempts === 1) throw new Error("Uncertain launch");
    return pending;
  };
  admitExecutions(client, 2, launch);
  const unrelated = new ExecutionStore(join(store.directory, "unrelated"));
  try { admitExecutions(unrelated, 2, launch); } finally { unrelated.close(); }
  admitExecutions(client, 2, launch);
  assert.equal(attempts, 1, "uncertain launches retain the retry delay");
  now += 5000;
  admitExecutions(client, 2, launch);
  now += 5000;
  admitExecutions(client, 2, launch);
  assert.equal(attempts, 2, "an in-flight launch is not repeated after the retry delay");
  assert.deepEqual(reads.mock.calls.map(call => call.arguments[0]), Array(4).fill(starting.id),
    "retained history, queued and running executions are not decoded");
  const worker = store.get(starting.id);
  assert.deepEqual(worker.args, input);
  assert(store.claim(starting.id, worker.args));
  assert.deepEqual(store.get(starting.id).args, input, "claim preserves the full input for duplicate checks");
  resolveLaunch(); await pending; await Promise.resolve();
  admitExecutions(client, 2, launch);
  assert.equal(attempts, 2, "claimed executions stop being launch candidates");
  assert.equal(reads.mock.callCount(), 4, "no candidates means no execution decoding");
});

test("v1 launches and old workers survive incremental file input adoption", t => {
  const { store } = fixture(t);
  const file = { mediaType: "application/octet-stream", data: "AGFiYw==", file: { name: "notes.bin" } };
  const legacy = store.reserve(request("legacy"), "/opt/releases/old", process.execPath);
  const input = { ...legacy.args, images: [file], messageId: "original" };
  const body = JSON.stringify(input);
  store.db.exec("CREATE TABLE launch_inputs (execution TEXT PRIMARY KEY, body TEXT NOT NULL)");
  store.db.prepare("INSERT INTO launch_inputs VALUES (?, ?)").run(legacy.id, body);
  const api = new ExecutionStore(store.directory);
  t.after(() => api.close());
  assert.equal(api.db.pragma("user_version", { simple: true }), 1);
  assert.equal(api.reserve(input, "/opt/releases/new", process.execPath).id, legacy.id);
  assert.deepEqual(api.admit(1)[0].args, input);
  // Simulate a retained host that claims without advertising file input support.
  store.db.prepare("UPDATE executions SET state='running' WHERE id=?").run(legacy.id);
  const send = { kind: "send" as const, text: "Next", messageId: "next", images: [file] };
  const raw = store.db.prepare("SELECT body FROM commands WHERE execution=?").pluck();
  assert.equal(api.enqueue(legacy.id, "send", send), "accepted");
  assert.equal(JSON.parse(raw.get(legacy.id) as string).images[0].data, file.data);
  store.finish(legacy.id);
  assert.equal(api.db.prepare("SELECT body FROM launch_inputs WHERE execution=?").pluck().get(legacy.id), body);

  const current = api.reserve(request("new"), "/opt/releases/new", process.execPath);
  api.admit(1);
  assert(store.claim(current.id));
  assert.equal(api.enqueue(current.id, "send", send), "accepted");
  const saved = raw.get(current.id) as string;
  assert(!saved.includes(file.data));
  assert.equal(api.enqueue(current.id, "send", send), "accepted");
  assert.throws(() => api.enqueue(current.id, "send", { ...send, images: [{ ...file, data: "" }] }), /different content/);
  assert.deepEqual(store.pending(current.id)[0].body, send);
  assert.deepEqual(store.pending(current.id), []);
  store.settle(current.id, "send", "delivered");
  const dir = join(api.directory, current.id + ".files");
  assert.equal(readdirSync(dir).length, 1);
  store.finish(current.id);
  assert(!existsSync(dir));
  assert.equal(api.enqueue(current.id, "send", send), "delivered");
  assert(!existsSync(dir), "a duplicate receipt never resurrects files");
  assert.equal(api.db.pragma("integrity_check", { simple: true }), "ok");
});

test("file inputs reject forged references and damaged bytes and recover cleanup after a crash", t => {
  const { store } = fixture(t);
  const file = { mediaType: "application/octet-stream", data: "AQ==", file: { name: "one.bin" } };
  const input = request("integrity");
  assert.throws(() => store.reserve({ ...input, images: [{ ...file, data: "file-v1:" + "a".repeat(64) + ":1" }] },
    "/opt/releases/new", process.execPath), /Invalid file/);
  const record = store.reserve({ ...input, images: [file] }, "/opt/releases/new", process.execPath);
  const dir = join(store.directory, record.id + ".files");
  const path = join(dir, readdirSync(dir)[0]);
  writeFileSync(path, Buffer.of(2));
  assert.throws(() => store.get(record.id).args.images![0].data, /checksum/);
  rmSync(path);
  assert.throws(() => store.get(record.id).args.images![0].data, /ENOENT/);
  store.db.prepare("UPDATE executions SET state='lost' WHERE id=?").run(record.id);
  store.sweepFiles();
  assert(!existsSync(dir));
});

test("execution admission, ownership and command receipts survive clients and reject duplicate intent", (t) => {
  const { store } = fixture(t);
  const first = store.reserve({ ...request("first"), messageId: "message-1" }, "/opt/releases/one", process.execPath);
  assert.equal(store.reserve({ ...request("first"), messageId: "message-1" }, "/opt/releases/two", process.execPath).id, first.id);
  assert.throws(() => store.reserve(request("first"), "/opt/releases/two", process.execPath));
  const second = store.reserve(request("second"), "/opt/releases/two", process.execPath);
  assert.deepEqual(store.admit(1).map((r) => r.id), [first.id]);
  assert.deepEqual(store.admit(1), []);
  assert(store.claim(first.id)); assert(!store.claim(first.id));
  store.append(first.id, { taskId: "first", kind: "question", payload: { requestId: "q", questions: [] } });
  const answer = { kind: "answer" as const, answer: { requestId: "q", answers: [] } };
  assert.equal(store.enqueue(first.id, "answer:q", answer), "accepted");
  assert.equal(store.enqueue(first.id, "answer:q", answer), "accepted");
  assert.equal(store.enqueue(first.id, "other-id", answer), "rejected");
  assert.throws(() => store.enqueue(first.id, "answer:q", { kind: "cancel" }));
  assert.equal(store.pending(first.id).length, 1);
  assert.equal(store.pending(first.id).length, 0, "uncertain claimed commands are not resent");
  store.finish(first.id, true);
  assert.equal(store.command(first.id, "answer:q")?.result, "unknown");
  assert.deepEqual(store.admit(1).map((r) => r.id), [second.id]);
});

for (const agent of ["claude", "codex"] as const) {
  test(`${agent}: application replacement retains the same execution and replays output and pending input`, { timeout: 25_000 }, async (t) => {
    const { root, store } = fixture(t);
    const children: ChildProcess[] = [];
    const clients: ExecutionBackend[] = [];
    let logs = "";
    t.after(async () => {
      for (const client of clients) client.close();
      for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) {
          try { process.kill(-child.pid!, "SIGKILL"); } catch { /* Already exited. */ }
          await new Promise<void>((resolve) => { child.once("exit", () => resolve()); });
        }
      }
    });
    for (const part of ["bin", "home", "control", "repo"]) mkdirSync(join(root, part));
    const binary = process.env.PALMAGENT_TEST_TASK_API;
    const release = binary ? join(root, "release") : "/opt/releases/one";
    if (binary) {
      const apiArtifacts = installScheduler(root, release);
      const source = new URL("../../src/bootstrap/provider.ts", import.meta.url).href;
      writeFileSync(join(release, "provider.js"), "import(" + JSON.stringify(import.meta.resolve("tsx/esm/api")) +
        ").then(({tsImport}) => tsImport(" + JSON.stringify(source) + ", " + JSON.stringify(import.meta.url) + "));");
      writeFileSync(join(release, "daemon", "manifest.json"), JSON.stringify({ apiArtifacts }));
    }
    const cli = fileURLToPath(new URL("../support/lifecycle-cli.cjs", import.meta.url));
    writeFileSync(join(root, "bin", agent), `#!${process.execPath}\nprocess.argv.splice(2,0,${JSON.stringify(agent)}); require(${JSON.stringify(cli)});\n`, { mode: 0o700 });
    const launch = (record: ReturnType<ExecutionStore["get"]>) => {
      const args = binary ? ["execution-host"] : ["--import", "tsx", fileURLToPath(new URL("../../src/bootstrap/execution-host.ts", import.meta.url))];
      const child = spawn(binary ?? process.execPath, [...args, store.directory, record.id], {
        cwd: binary ? release : undefined,
        detached: true, stdio: "pipe", env: { PALMAGENT_DAEMON_DATA: binary ? root : undefined, PALMAGENT_HOST_READY: binary ? join(root, "host.ready") : undefined,
          PATH: `${join(root, "bin")}:/usr/bin:/bin`, HOME: join(root, "home"), PROBE_CONTROL: join(root, "control") },
      });
      children.push(child); child.stdout?.on("data", (data) => { logs += data; }); child.stderr?.on("data", (data) => { logs += data; });
    };
    const create = (source: string) => {
      // A retained host must also work across rollback to a legacy coordinator.
      const client = new ExecutionBackend(store.directory, source, process.execPath, 2, launch);
      clients.push(client);
      return client;
    };
    const first = create(release);
    const args = { taskId: "task", executionId: randomUUID(), cwd: join(root, "repo"), prompt: JSON.stringify({ key: agent, mode: "answered-hold" }), interactive: true };
    const events: RawEvent[] = [];
    first.agentRunner(agent).start(args, (event) => events.push(event));
    const marker = (suffix: string) => join(root, "control", agent + suffix);
    await until(() => existsSync(marker(".ready")), `provider starts ${logs}`);
    const original = JSON.parse(readFileSync(marker(".ready"), "utf8"));
    const execution = store.latest("task")!;
    if (binary) {
      assert.equal(execution.pid, children[0].pid, "the Go host owns the reservation");
      await until(() => existsSync(join(root, "host.ready")), "host readiness");
      assert.equal(JSON.parse(readFileSync(join(root, "host.ready"), "utf8")).pid, execution.pid);
    }
    await until(() => events.some((event) => JSON.stringify(event).includes(`${agent}:before`)), "first event projection");
    first.close(); clients.splice(clients.indexOf(first), 1);
    writeFileSync(marker(".ping"), "");
    await until(() => store.get(execution.id).lastSeq > events.length, "output persists without a web client");
    process.kill(original.pid, 0);
    const second = create("/opt/releases/two");
    const replay: RawEvent[] = [];
    assert.equal(execution.id, args.executionId);
    assert.throws(() => second.agentRunner(agent).start({ ...args, executionId: randomUUID(), reattach: true },
      event => replay.push(event)), /does not match this turn/);
    const handle = second.agentRunner(agent).start({ ...args, reattach: true }, (event) => replay.push(event));
    await until(() => replay.some((event) => JSON.stringify(event).includes(`${agent}:ping`)), "replay catches up");
    assert.equal(store.latest("task")!.id, execution.id);
    assert.equal(store.latest("task")!.release, release);
    assert.equal(children.length, 1, "reconnection must not start a replacement process");
    assert.deepEqual(JSON.parse(readFileSync(marker(".ready"), "utf8")), original);
    assert(await handle.answer({ requestId: agent === "claude" ? "q1" : '"q1"', answers: [{ question: "Continue?", selected: ["Yes"] }] }));
    await until(() => existsSync(marker(".answer")), "answer reaches the original stdin");
    // Final output must survive a writer held past the former five-second timeout.
    const blocker = new ExecutionStore(store.directory);
    t.after(() => blocker.close());
    blocker.db.exec("BEGIN IMMEDIATE");
    writeFileSync(marker(".release"), "");
    try {
      await new Promise(resolve => setTimeout(resolve, 6_000));
      assert.equal(children[0].exitCode, null, logs);
      assert.equal(store.get(execution.id).state, "running");
    } finally { blocker.db.exec("ROLLBACK"); }
    await handle.done;
    assert(replay.some((event) => JSON.stringify(event).includes(`${agent}:after`)), logs);
    assert.equal(store.get(execution.id).state, "finished");
    assert.match(logs, /execution_store_busy/);
    assert.match(logs, /execution_store_recovered/);
  });
}

test("cancellation serializes with admission and prevents a delayed host from claiming", t => {
  const { store } = fixture(t);
  const queued = store.reserve(request("queued"), "/opt/releases/one", process.execPath);
  assert.equal(store.cancelBeforeStart(queued.id), true);
  assert.deepEqual(store.admit(1), []);
  assert.equal(store.claim(queued.id), false);
  const starting = store.reserve(request("starting"), "/opt/releases/one", process.execPath);
  store.admit(1);
  assert.equal(store.cancelBeforeStart(starting.id), true);
  assert.equal(store.claim(starting.id), false);
  const running = store.reserve(request("running"), "/opt/releases/one", process.execPath);
  store.admit(1); store.claim(running.id);
  assert.equal(store.cancelBeforeStart(running.id), false);
  assert.equal(store.get(running.id).state, "running");
});

test("fresh sessions may share a directory, but an established provider session has one owner", t => {
  const { store } = fixture(t);
  const first = store.reserve(request("owner"), "/opt/releases/one", process.execPath);
  store.reserve({ ...request("other"), cwd: first.args.cwd }, "/opt/releases/one", process.execPath);
  store.admit(2); store.claim(first.id); store.bindSession(first.id, "provider-session");
  assert.throws(() => store.reserve({ ...request("duplicate"), resumeId: "provider-session" }, "/opt/releases/two", process.execPath));
  store.finish(first.id);
  assert(store.reserve({ ...request("later"), resumeId: "provider-session" }, "/opt/releases/two", process.execPath));
});

if (process.env.PALMAGENT_TEST_TASK_API) test("native ACP preserves the last reply on EOF and rejects malformed frames", () => {
  const relay = (input: string) => spawnSync(process.env.PALMAGENT_TEST_TASK_API!, ["acp", "/bin/cat"],
    { input, encoding: "utf8", timeout: 10_000 });
  const message = JSON.stringify({ jsonrpc: "2.0", id: 1, result: "text\n".repeat(8192) });
  const valid = relay(message);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stdout, message + "\n");
  const invalid = relay("not JSON\n");
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /invalid ACP message/);
});

test("provider completion waits for final pipe data after process exit", () => {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough() });
  const handle = new ChildProcHandle("drain", child as unknown as ConstructorParameters<typeof ChildProcHandle>[1]);
  const observed: string[] = [];
  handle.onLine((_seq, line) => observed.push(line));
  handle.onExit(code => observed.push(`exit:${code}`));
  child.stdout.write("first\n");
  child.emit("exit", 0);
  child.stdout.write("last");
  assert.deepEqual(observed, ["first"]);
  child.emit("close", 0);
  assert.deepEqual(observed, ["first", "last", "exit:0"]);
});

test("a failed provider spawn completes exactly once", async t => {
  const backend = new InProcessBackend();
  t.after(() => backend.close());
  const handle = backend.start({ turnId: "missing", command: "/nonexistent/palmagent-test-provider", argv: [], cwd: tmpdir() });
  const exits: Array<number | null> = [];
  await new Promise<void>(resolve => handle.onExit(code => { exits.push(code); resolve(); }));
  assert.deepEqual(exits, [-1]);
});

test("retained executions without skill capability reject selection before enqueueing a command", async t => {
  const { store } = fixture(t);
  const old = store.reserve(request("legacy-skills"), "/opt/releases/previous", process.execPath);
  const backend = new ExecutionBackend(store.directory, "/opt/releases/current", process.execPath, 1, () => {});
  t.after(() => backend.close());
  const handle = backend.agentRunner("codex").start({ taskId: "legacy-skills", cwd: "/tmp/legacy-skills", prompt: "", reattach: true }, () => {});
  const result = await handle.send!("Check", undefined, "skill-message", [{ id: "skill", name: "doctor", source: "repo" }]);
  assert.equal(result, "rejected");
  assert.deepEqual(store.pending(old.id), []);
});

test("skill inputs persist beside v1 args without breaking older execution readers", t => {
  const { store } = fixture(t);
  const skills = [{ id: "skill", name: "palmagent:doctor", source: "palmagent" }];
  const args = { ...request("selected-skill"), messageId: "selected-message", images: [{ mediaType: "image/png", data: "YQ==" }] };
  const record = store.reserve(args, "/opt/releases/current", process.execPath, skills);
  assert.deepEqual(store.get(record.id).skills, skills);
  const raw = store.db.prepare("SELECT args FROM executions WHERE id=?").get(record.id) as { args: string };
  assert.deepEqual(JSON.parse(raw.args), args, "v1 readers see unchanged argument shape");
  store.admit(1);
  assert(store.claim(record.id));
  assert(!store.claim(record.id), "a repeated claim cannot replace the original launch input");
  assert.equal(store.get(record.id, false).args.images, undefined);
  const followUp = { kind: "send" as const, messageId: "follow-up", text: "Check again", skills };
  store.enqueue(record.id, followUp.messageId, followUp);
  const reopened = new ExecutionStore(store.directory);
  t.after(() => reopened.close());
  assert.deepEqual(reopened.get(record.id).args, args);
  assert.deepEqual(reopened.command(record.id, followUp.messageId)?.body, followUp);
  assert.equal(reopened.reserve(args, record.release, process.execPath, skills).id, record.id);
  assert.throws(() => reopened.reserve({ ...args, images: [] }, record.release, process.execPath, skills), /already owns/);
  assert.throws(() => store.reserve(args, record.release, process.execPath, []), /already owns/);
});

test("temporary thread selection survives a worker restart without changing v1 arguments", t => {
  const { store } = fixture(t);
  const client = new ExecutionBackend(store.directory, "/opt/releases/current", process.execPath, 1, () => {});
  t.after(() => client.close());
  const args = { ...request("temporary"), messageId: "message" };
  client.agentRunner("codex").start({ ...args, ephemeral: true }, () => {});
  const reopened = new ExecutionStore(store.directory);
  t.after(() => reopened.close());
  const record = reopened.latest(args.taskId)!;
  assert.equal(record.ephemeral, true);
  assert.deepEqual(record.args, args);
  assert.throws(() => reopened.reserve(args, record.release, process.execPath), /already owns/);
});

test("context compaction operation is preserved across the execution process boundary", async t => {
  const { store } = fixture(t);
  const client = new ExecutionBackend(store.directory, "/opt/releases/current", process.execPath, 1, () => {});
  t.after(() => client.close());
  client.agentRunner("codex").start({ taskId: "compact", cwd: "/tmp/workspace", prompt: "", resumeId: "existing-thread", interactive: true, operation: "compact" }, () => {});
  const record = store.latest("compact")!;
  assert.equal(record.args.operation, "compact");
  assert.equal(record.args.resumeId, "existing-thread");
  assert.equal(record.args.prompt, "");
});

test("reopening and replay do not need the execution writer or decode retained launch input", async t => {
  const { store } = fixture(t);
  const record = store.reserve(request("idle"), "/opt/releases/one", process.execPath);
  store.admit(1); store.claim(record.id);
  store.setCapacity(1);
  const blocker = new ExecutionStore(store.directory);
  t.after(() => blocker.close());
  store.db.pragma("busy_timeout = 0");
  blocker.db.exec("BEGIN IMMEDIATE");
  try {
    assert.deepEqual(store.pending(record.id), []);
    assert.deepEqual(store.admit(1), []);
    const backend = new ExecutionBackend(store.directory, record.release, record.node, 1);
    try {
      t.mock.method(backend.store, "get", () => { throw new Error("Unexpected launch payload read"); });
      assert.deepEqual(await backend.listLive(), ["idle"]);
      const state = { stopping: true, steerRestart: false, pendingSteer: [] };
      backend.saveControl("idle", state);
      assert.deepEqual(backend.loadControl("idle"), state);
    } finally { backend.close(); }
  } finally { blocker.db.exec("ROLLBACK"); }
  const reopened = new ExecutionBackend(store.directory, record.release, record.node, 1);
  try {
    assert.equal(reopened.loadControl("idle")?.stopping, true);
    reopened.saveControl("idle", { stopping: false, steerRestart: false, pendingSteer: [] });
  } finally { reopened.close(); }
  assert.deepEqual(store.loadControl("idle"), { stopping: false, steerRestart: false, pendingSteer: [] });
  assert.deepEqual(JSON.parse(store.db.prepare("SELECT body FROM control_state WHERE taskId=?").pluck().get("idle") as string),
    { stopping: false, steerRestart: false, pendingSteer: [] }, "the final snapshot returns to SQLite after the writer releases");
  const reads = t.mock.method(store, "get");
  const seq = store.append(record.id, { taskId: "idle", kind: "assistant_text", payload: { text: "output" } });
  assert.equal(store.progress(record.id).lastSeq, seq);
  assert.equal(reads.mock.callCount(), 0, "event appends never parse attachment-bearing launch arguments");
});

test("command claim and receipt retry preserve one delivery under real write contention", async t => {
  const { store } = fixture(t);
  const record = store.reserve(request("receipt"), "/opt/releases/one", process.execPath);
  store.admit(1); store.claim(record.id);
  store.append(record.id, { taskId: record.taskId, kind: "question", payload: { requestId: "q", questions: [] } });
  store.enqueue(record.id, "answer", { kind: "answer", answer: { requestId: "q", answers: [] } });
  const blocker = new ExecutionStore(store.directory);
  const reports: string[] = [];
  const persistence = new ExecutionPersistence(message => reports.push(message));
  t.after(() => { persistence.close(); blocker.close(); });
  store.db.pragma("busy_timeout = 0");
  const unlock = async <T>(operation: () => Promise<T>) => {
    blocker.db.exec("BEGIN IMMEDIATE");
    const result = operation();
    try {
      await until(() => reports.some(line => line.includes('"event":"execution_store_busy"')), "retry starts");
    } finally { blocker.db.exec("ROLLBACK"); }
    return result;
  };
  let deliveries = 0;
  let releaseReceipt: Promise<void> | undefined;
  const handle = {
    answer: () => {
      deliveries++;
      assert.deepEqual(blocker.pending(record.id), [], "another reader cannot reclaim delivery");
      blocker.db.exec("BEGIN IMMEDIATE");
      releaseReceipt = until(() => reports.some(line => line.includes('"operation":"settle"')), "receipt retry starts")
        .finally(() => blocker.db.exec("ROLLBACK"));
      return true;
    },
    steer: () => false, approve: () => false, interrupt: () => false, cancel: () => {}, done: new Promise<void>(() => {}),
  };
  await unlock(() => drainExecutionCommands(store, persistence, record.id, handle, () => false));
  await releaseReceipt;
  await drainExecutionCommands(store, persistence, record.id, handle, () => false);
  assert.equal(deliveries, 1);
  assert.equal(store.command(record.id, "answer")?.result, "delivered");
  assert.equal(store.get(record.id).question, null);
  assert.equal(store.events(record.id, 0).filter(row => (row.event.payload as { subtype?: string }).subtype === "answer").length, 1);
  assert.deepEqual(store.pending(record.id), []);
  assert(reports.some(line => line.includes("execution_store_recovered")));
});

test("permanent persistence errors stop the ordered queue without retrying later writes", async t => {
  const persistence = new ExecutionPersistence(() => {});
  t.after(() => persistence.close());
  let calls = 0;
  const failure = Object.assign(new Error("synthetic storage failure"), { code: "SQLITE_FULL" });
  await assert.rejects(persistence.run("event", () => { calls++; throw failure; }), failure);
  await assert.rejects(persistence.run("finish", () => { calls++; }), failure);
  assert.equal(calls, 1);
});

test("command hints wake only their execution and legacy clients retain periodic reconciliation", async t => {
  const { store } = fixture(t);
  let wakes = 0;
  const dispose = watchExecutions(store.directory, () => { wakes++; }, "target");
  t.after(dispose);
  notifyExecutionCommands(store.directory, "other");
  writeFileSync(join(store.directory, "executions.sqlite-wal-hint"), "unrelated output");
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(wakes, 0);
  notifyExecutionCommands(store.directory, "target");
  await until(() => wakes > 0, "target hint");
  const before = wakes;
  await until(() => wakes > before, "periodic reconciliation without a hint");
});

test("an exhausted busy retry window fails explicitly and does not run later writes", async t => {
  const reports: string[] = [];
  const persistence = new ExecutionPersistence(message => reports.push(message), 0);
  t.after(() => persistence.close());
  const busy = Object.assign(new Error("synthetic lock contention"), { code: "SQLITE_BUSY" });
  let calls = 0;
  await assert.rejects(persistence.run("event", () => { calls++; throw busy; }), busy);
  await assert.rejects(persistence.run("finish", () => { calls++; }), busy);
  assert.equal(calls, 1);
  persistence.close();
  const metrics = JSON.parse(reports.find(line => line.includes("execution_store_metrics"))!);
  assert.equal(metrics.operations.event.busyRetries, 1);
  assert.equal(metrics.operations.event.calls, 0);
});
