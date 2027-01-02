import { spawn } from "node:child_process";
import Database from "better-sqlite3";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { processIdentity } from "../../src/platform/process/identity.js";
import { ExecutionBackend } from "../../src/modules/agents/adapters/outbound/execution-client.js";
import { ExecutionStore } from "../../src/modules/agents/adapters/outbound/execution-store.js";
import { goAuth } from "../../src/modules/auth/adapters/outbound/go-auth.js";
import { taskApiBinary } from "../support/task-api.js";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Db } from "../../src/composition/database.js";
import { openTaskDatabase } from "../../src/composition/task-database.js";
import { ResourceScope } from "../../src/kernel/resource-scope.js";
import { createAttachmentStorage } from "../../src/composition/attachments.js";
import { MessageController } from "../../src/modules/tasks/application/use-cases/message-controller.js";
import { PushService } from "../../src/modules/tasks/adapters/outbound/web-push.js";
import { NativeRetainedTurns } from "../../src/modules/tasks/adapters/outbound/native-retained-turns.js";
import { acquireRuntimeLock } from "../../src/platform/filesystem/update-lock.js";
import { NodeIdentifierGenerator } from "../../src/platform/process/id-generator.js";

test("native queue commits before dispatch, rolls back with completion and preserves uncertain delivery across owner replacement", async t => {
  const root = mkdtempSync(join(tmpdir(), "palmagent-task-owner-"));
  const path = join(root, "database.sqlite"), binary = taskApiBinary(root);
  const lease = acquireRuntimeLock(root);
  const db = new Db(path);
  const retainedReader = new Db(path);
  t.after(() => retainedReader.close());
  const ids = new NodeIdentifierGenerator();
  let native = new NativeRetainedTurns(binary, path, lease.fd);
  t.after(async () => { await native.close(); db.close(); lease(); rmSync(root, { recursive: true, force: true }); });
  const space = { id: "space", name: "Fixture 🌱", path: root, vcs: "git" as const, defaultBaseRef: "main", createdAt: 1 };
  // The upgrade must accept Node's existing credentials before recovery.
  const keys = join(root, "vapid.json"), subject = "mailto:alerts@example.org";
  const original = new PushService(native, keys, subject).getPublicKey();
  assert.ok(original);
  assert.equal(new PushService(native, keys, subject, native).getPublicKey(), original);
  db.selectTaskOwner(native);
  assert.throws(() => db.registerRepo(space), /recovery has not committed/);
  assert.equal(retainedReader.getRepo(space.id), undefined);
  assert.throws(() => db.setRepoBaseRef(space.id, "develop"), /recovery has not committed/);
  assert.deepEqual(native.recover([], () => assert.fail("unexpected attachment"), 1), { reattached: [], recovered: [] });
  const auth = goAuth(body => native.requestAuth(body), work => native.transaction(work));
  const now = Date.now();
  const credential = { credentialId: "id", publicKey: "fixture", transports: ["internal"], counter: 0, createdAt: now, lastUsedAt: null, label: null };
  auth.transaction(() => {
    auth.insertCredential(credential);
    auth.createSession("fixture", now, now + 60_000);
    auth.createEnrollToken("enroll", now + 60_000, "fixture");
    auth.save("pending", { clientId: "id", clientSecret: "fixture", bindingKey: "key", owner: null, expiresAt: now + 60_000 });
  });
  assert.deepEqual(auth.getCredential("id"), credential);
  assert.deepEqual(auth.listCredentials(), db.auth.listCredentials());
  assert.deepEqual(auth.read("pending"), db.gitHubBindings.read("pending"));
  assert.deepEqual(auth.sessionStatus!("fixture", 60_000, "browser"), { authenticated: true, credentialCount: 1 });
  auth.createSession("expired", now - 61_000, now + 60_000);
  assert.deepEqual(auth.sessionStatus!("expired", 60_000), { authenticated: false, credentialCount: 1 });
  assert.equal(auth.getSession("expired"), undefined);
  assert.equal(auth.checkSession!("fixture", 60_000, "browser"), true);
  assert.deepEqual(auth.listSessions(now, now - 60_000), db.auth.listSessions(now, now - 60_000));
  auth.createSession("other", now, now + 60_000);
  const devices = auth.devices!("fixture", 60_000)!.devices;
  assert.deepEqual(devices.map(d => [d.current, "token" in d]), [[true, false], [false, false]]);
  assert.equal(auth.devices!("absent", 60_000, "revoke-others"), undefined);
  assert.deepEqual(auth.devices!("fixture", 60_000, `revoke-device:${devices[0].id}`)!.devices, devices);
  assert.deepEqual(auth.devices!("fixture", 60_000, "revoke-others"), { devices: [devices[0]], revoked: ["other"] });
  const epoch = auth.authEpoch();
  assert.throws(() => auth.transaction(() => { auth.revokeSessions(); throw new Error("cancel"); }), /cancel/);
  assert.equal(auth.authEpoch(), epoch);
  assert.equal(auth.getEnrollToken("enroll", now)?.sessionToken, "fixture");
  auth.revokeSessions();
  assert.equal(auth.authEpoch(), epoch + 1);
  assert.equal(auth.getEnrollToken("enroll", now), undefined);
  assert.equal(auth.read("pending"), undefined);
  assert.equal(auth.checkSession!("fixture", 60_000), false);
  assert.equal(auth.deleteCredential("id"), true);
  assert.equal(db.registerRepo(space), null);
  db.setRepoBaseRef(space.id, "develop");
  assert.deepEqual(retainedReader.getRepo(space.id), { ...space, defaultBaseRef: "develop" });
  // Older catalogs may already have a second row with the same path and timestamp.
  db.insertRepo({ ...space, id: "legacy-copy" });
  const paths = [root + "/unregistered", root];
  assert.deepEqual(native.spaces.discoveredRepoIds(paths), [[root, "legacy-copy"]]);
  assert.deepEqual(retainedReader.discoveredRepoIds(paths), native.spaces.discoveredRepoIds(paths));
  const retry = { ...space, id: "retry", name: "duplicate" };
  assert.deepEqual(db.registerRepo(retry), { ...space, defaultBaseRef: "develop" });
  assert.deepEqual(retainedReader.registerRepo(retry), db.getRepoByPath(root));
  assert.equal(retainedReader.getRepo(retry.id), undefined);
  assert.throws(() => db.registerRepo({ ...space, path: root + "/other" }), /UNIQUE/);
  const task = { taskId: "task", repoId: "space", agent: "codex", prompt: "Initial", status: "idle",
    permission: "read-only", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 } as const;
  const file = { id: ids.uuid(), taskId: "task", mediaType: "image/png" as const, size: 8, digest: "fixture", unusedSince: null, expiredAt: null };
  const source = "/artifacts/image.png";
  const stage = () => native.attachments.transaction(() => {
    native.attachments.insertAttachment(file);
    native.attachments.registerDeliveredImage(task.taskId, source, file.id);
  });
  assert.throws(() => native.create(task, () => { stage(); throw new Error("staging failed"); }), /staging failed/);
  assert.equal(db.getTask("task"), undefined);
  assert.equal(db.attachment("task", file.id), undefined);
  assert.equal(native.attachments.deliveredImageId(task.taskId, source), undefined);
  native.create(task, stage);
  assert.equal(native.attachments.deliveredImageId(task.taskId, source), file.id);
  assert.deepEqual(native.attachments.attachmentReferences(task.taskId).history, new Set([file.id]));
  assert.deepEqual(native.attachments.attachmentByDigest("task", file.digest), db.attachment("task", file.id));
  const events = [{ taskId: "task", agent: "codex" as const, kind: "assistant_text" as const, payload: { text: "stream" }, ts: 2 }];
  assert.equal(db.appendAgentEvents("task", events, 1)[0].seq, 1);
  assert.equal(db.conversationPage("task").cursor, 1);
  assert.equal(db.getTaskRawSeq("task"), 1);
  assert.throws(() => native.append("task", events, 2, { boundary: -1 }), /Invalid projection boundary/);
  assert.equal(db.conversationPage("task").cursor, 1);
  assert.equal(db.getTaskRawSeq("task"), 1);
  assert.equal(db.eventCursor("task"), 1);
  assert.deepEqual(db.conversationDetails("task", 1), retainedReader.conversationDetails("task", 1));
  assert.deepEqual(db.historyPage("task", 2), retainedReader.historyPage("task", 2));
  assert.deepEqual(db.historyChanges("task", 0, 1, false), retainedReader.historyChanges("task", 0, 1, false));
  const recordPage = db.executionRecords("task");
  assert.deepEqual(recordPage, retainedReader.executionRecords("task"));
  const version = recordPage.records[0].version;
  assert.deepEqual(db.executionRecordContent("task", 1, version, 2), retainedReader.executionRecordContent("task", 1, version, 2));
  // The two imported batches retain their intermediate revision and cursor
  // even when a terminal result changes the prior transcript display block.
  const mirror = { ...task, taskId: "imported" };
  native.create(mirror, () => {});
  const terminal = { taskId: mirror.taskId, agent: "codex" as const, kind: "result" as const, payload: {}, ts: 3 };
  db.importSessionEvents(mirror, events, undefined, {events: [terminal], ids: ["turn/result"]});
  assert.equal(db.importSessionEvents(mirror, [], []).length, 0);
  assert.equal(db.importSessionEvents(mirror, [terminal], ["turn/result"]).length, 0);
  assert.equal(db.conversationPage(mirror.taskId).cursor, 2);
  const replay = { ...task, taskId: "replay", sessionControl: { owner: "returning" as const, home: root,
    transcript: "fixture", cursor: 64, prefixHash: "fixture" } };
  native.create({ ...replay, sessionControl: undefined }, () => {});
  const sync = () => db.importSessionEvents(replay, events, ["transcript/session/0/0"],
    {events: [terminal], ids: ["turn/result"]});
  assert.equal(sync().length, 2);
  assert.equal(sync().length, 0);
  assert.equal(db.getTask(replay.taskId)?.sessionControl?.cursor, 64);
  const extend = () => db.importSessionEvents(replay, [{ ...events[0], payload: { text: "stream end" } }], ["transcript/session/0/0"]);
  const [suffix] = extend();
  const writer = new Database(path);
  try { writer.prepare("DELETE FROM events WHERE id=?").run(suffix.id); }
  finally { writer.close(); }
  assert.deepEqual(extend().map(row => row.event.payload), [{ text: " end" }]);
  assert.deepEqual(extend(), []);
  const question = { requestId: "ask", questions: [] };
  const questionEvent = { ...terminal, kind: "question" as const, payload: question };
  native.metadata.setTaskStatus(mirror.taskId, "running", false, 4);
  assert.throws(() => native.append(mirror.taskId, [questionEvent], 1, { boundary: -1 },
    undefined, {independent: true, sessionId: "provider-session"}), /Invalid projection boundary/);
  assert.equal(db.getTask(mirror.taskId)?.pendingInput, undefined);
  assert.equal(db.getTask(mirror.taskId)?.sessionId, undefined);
  db.appendAgentEvents(mirror.taskId, [questionEvent], 1, {independent: true, sessionId: "provider-session"});
  assert.deepEqual(db.getTask(mirror.taskId)?.pendingInput, question);
  assert.equal(db.getTask(mirror.taskId)?.status, "awaiting_input");
  native.taskAction(mirror.taskId, {action: "cancel", handle: false, connected: false, now: 5});
  const shared = { ...task, taskId: "shared", sessionControl: {owner: "shared" as const, home: root, transcript: "", cursor: 0, prefixHash: ""} };
  native.create(shared, () => {});
  const observed = {running: true, sending: false, now: 3, runId: ids.uuid()};
  assert.equal(native.sharedSnapshot(shared.taskId, observed)?.status, "running");
  assert.equal(db.readMessageState(shared.taskId)?.runId, observed.runId);
  assert.equal(native.sharedSnapshot(shared.taskId, {...observed, running: false}), null);
  assert.equal(native.sharedSnapshot(shared.taskId, {...observed, running: false, completed: true})?.status, "idle");
  assert.equal(db.readMessageState(shared.taskId)?.runId, null);
  const attachments = createAttachmentStorage(native.attachments);
  let starts = 0, runId: string;
  const controller = new MessageController(db, {
    assertWritable() {}, canStart: () => true, settings: () => ({}), changed() {},
    start(id, message) {
      starts++;
      assert.equal(db.readMessageState(id)?.messages[0].status, "sending");
      runId = controller.beginRun(id, message.id, undefined, true);
      native.start(id, runId, 5);
    },
    steer: async () => "delivered",
  }, attachments, ids, { now: () => 1, after: () => () => {} }, native);
  t.after(() => controller.close());
  const req = { clientMessageId: ids.uuid(), mode: "send" as const, text: 'Unicode 🌱, \ud800, \ue000 and "quotes"', expectedRunId: null };
  const first = controller.submit("task", req);
  assert.deepEqual(controller.submit("task", req), first);
  assert.throws(() => controller.submit("task", { ...req, text: "changed" }), /different content/);
  assert.equal(db.readMessageState("task")?.messages[0].text, req.text);
  assert.equal(starts, 1);
  native.metadata.setTaskTitle("task", "Current", 6);
  native.metadata.setProviderTitle("task", "Native session title");
  assert.equal(db.getTask("task")?.providerTitle, "Native session title");
  assert.throws(() => native.metadata.transaction(() => {
    native.metadata.setTaskTitle("task", "Partial", 7);
    native.metadata.setTaskStatus("missing", "idle", false, 7);
  }), /Task disappeared/);
  assert.equal(db.getTask("task")?.title, "Current");
  assert.equal(db.getTask("task")?.status, "running");
  assert.throws(() => native.taskAction("task", {action: "stop", expected: {id: null}, handle: true, connected: false, now: 7}), /active turn changed/);
  assert.equal(db.readMessageState("task")?.executionId, runId!);
  assert.equal(db.readMessageState("task")?.runtimeStarted, true);
  assert(!("fingerprint" in first.messages[0]));
  assert.throws(() => db.transaction(() => controller.finish("task", false, false)), /native Task transaction/);
  assert.throws(() => native.transaction(() => {
    native.metadata.setTaskStatus("task", "idle", false, 7);
    controller.finish("task", false, false, undefined, false);
    native.append("task", events, 2, { boundary: -1 });
  }), /Invalid projection boundary/);
  assert.equal(db.readMessageState("task")?.runId, runId!);
  assert.equal(db.getTask("task")?.status, "running");
  assert.equal(db.eventCursor("task"), 1);
  const reserved = { ...task, taskId: "reserved", status: "queued" as const };
  const prompt = () => ({ subtype: "dispatch", text: reserved.prompt });
  assert.throws(() => native.dispatch(reserved, () => ({ subtype: "invalid" })), /Invalid first Task event/);
  assert.equal(retainedReader.getTask("reserved"), undefined, "the failed prompt rolled back the reservation");
  assert.equal(native.dispatch(reserved, prompt).seq, 1);
  native.dispatch({ ...reserved, taskId: "queued-again" }, prompt, () => {
    assert.equal(retainedReader.getTask("queued-again"), undefined, "file preparation is inside the creation transaction");
  });
  native.queue("queued-again", {kind: "beginRun", id: ids.uuid(), retained: true});
  await native.close();
  native = new NativeRetainedTurns(binary, path, lease.fd);
  assert.throws(() => native.recover([], () => assert.fail(), 8), /no execution identity/);
  assert.equal(db.readMessageState("task")?.messages[0].status, "sending");
  const attached: string[] = [];
  assert.deepEqual(native.recover(["task", "queued-again"], id => attached.push(id), 9), { reattached: ["task"], recovered: ["queued-again", "reserved"] });
  assert.deepEqual(attached, ["task"]);
  assert.equal(db.readMessageState("task")?.messages[0].status, "unknown");
  assert.equal(db.readMessageState("task")?.paused, true);
  db.selectTaskOwner(native);
  for (const id of ["reserved", "queued-again"]) assert.equal(db.eventCursor(id), 1, "recovery preserves the initial prompt");
  assert.deepEqual(db.registerRepo(retry), { ...space, defaultBaseRef: "develop" });
  assert.throws(() => db.deleteRepo(space.id), /active work/);
  for (const task of db.listTasks()) native.metadata.setTaskStatus(task.taskId, "archived", false, 10);
  db.deleteRepo("space");
  assert.equal(db.getRepo("space"), undefined);
  assert.equal(db.getTask("task"), undefined);
  assert.equal(db.attachment("task", file.id), undefined);
});

test("Go transcript matches replay across late phases, approvals, tools, failure and a new turn", async t => {
  const root = mkdtempSync(join(tmpdir(), "palmagent-render-"));
  const db = new Db(join(root, "go.db")), reference = new Db(join(root, "reference.db"));
  const lease = acquireRuntimeLock(root);
  const native = new NativeRetainedTurns(taskApiBinary(root), db.path, lease.fd);
  t.after(async () => { await native.close(); db.close(); reference.close(); lease(); rmSync(root, { recursive: true, force: true }); });
  for (const store of [db, reference]) {
    store.insertRepo({ id: "r", name: "Fixture", path: root, vcs: "none", defaultBaseRef: "", createdAt: 1 });
    store.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "Initial", status: "idle", permission: "read-only", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  }
  db.selectTaskOwner(native);
  native.recover([], () => assert.fail(), 1);
  const request = { requestId: "request", tool: "shell" };
  const sequence: [string, object][] = [
    ["status", { subtype: "dispatch", text: "synthetic input" }],
    ["assistant_text", { text: "progress", messageId: "m" }],
    ["assistant_text", { text: " 🌱\ud800", messageId: "m" }],
    ["status", { subtype: "assistant_message", messageId: "m", phase: "progress" }],
    ["tool_call", { id: "x", input: { command: ["echo", "ok"] } }],
    ["approval_request", request],
    ["status", { subtype: "approval", request, decision: "approve" }],
    ["tool_result", { tool_use_id: "x", status: "failed", output: "large".repeat(5000) }],
    ["assistant_text", { text: "answer", phase: "final" }],
    ["error", { message: "synthetic failure" }],
    ["result", { subtype: "error_during_execution" }],
    ["status", { subtype: "process_exit", code: 1 }],
    ["status", { subtype: "followup", source: "local", text: "<environment_context>hidden</environment_context>" }],
    ["status", { subtype: "followup", text: "new" }],
    ["output_image", { path: "generated.png", source: "message" }],
    ["result", { result: "final" }],
  ];
  for (const [index, [kind, payload]] of sequence.entries()) {
    const event = { taskId: "t", agent: "codex", kind, payload, ts: index } as import("@palmagent/shared").AgentEvent;
    for (const store of [db, reference]) store.appendAgentEvents("t", [event]);
    const page = db.conversationPage("t");
    assert.deepEqual(page, reference.conversationPage("t"), "page at " + index);
    assert.deepEqual(db.conversationChanges("t", index), reference.conversationChanges("t", index), "patch at " + index);
    for (const item of page.transcript ?? []) if (item.type === "activity") {
      assert.deepEqual(db.conversationSteps("t", item.key), reference.conversationSteps("t", item.key));
    }
  }
  const text = "🌱 progress <&> ".repeat(5000);
  db.appendAgentEvents("t", [{ taskId: "t", agent: "codex", kind: "assistant_text", payload: { text, phase: "progress" }, ts: 21 }]);
  const activity = db.conversationPage("t").transcript?.at(-1);
  assert(activity?.type === "activity" && activity.previewContent);
  const { key, member, version } = activity.previewContent;
  assert(db.conversationContent("t", key, version, 0, member).chunk.includes("progress"));
});

test("retained journal replays complete pages, fences receipts and detects exit without another write", { timeout: 20_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "palmagent-retained-"));
  const directory = join(root, "executions"), binary = taskApiBinary(root);

  const failed = () => assert.fail("Go journal closed unexpectedly");
  const peer = spawn(process.execPath, ["-e", "process.stdin.resume()"], { stdio: "pipe" });
  const exited = once(peer, "exit");
  const lease = acquireRuntimeLock(root);
  const resources = new ResourceScope();
  const { db, owner } = openTaskDatabase(join(root, "palmagent.db"), resources, {
    binary, lease: lease.fd, directory: root, failed,
  });
  assert(owner);
  const api = new ExecutionBackend(directory, root, process.execPath, 1, () => {}, owner.openJournal);
  const host = new ExecutionStore(directory);
  t.after(async () => {
    peer.kill(); await exited;
    api.close(); host.close(); await resources.close(); lease();
    rmSync(root, { recursive: true, force: true });
  });
  const id = randomUUID();
  const args = { taskId: "retained", executionId: id, prompt: "test", cwd: root, interactive: true };
  owner.recover([], () => assert.fail(), 1);
  db.insertRepo({ id: "space", name: "Space", path: root, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  owner.create({ taskId: args.taskId, repoId: "space", agent: "codex", prompt: "test", status: "queued",
    permission: "read-only", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  owner.queue(args.taskId, { kind: "beginRun", id, retained: true });
  owner.start(args.taskId, id, 2);
  const old = owner.track(args.taskId, id, 0);
  const ticket = owner.track(args.taskId, id, 0);
  const received: number[] = [];
  const callbacks: number[] = [];
  let caught!: () => void;
  const caughtUp = new Promise<void>(resolve => { caught = resolve; });
  const emit: import("../../src/modules/agents/api.js").Emit = (event, seq) => {
    callbacks.push(seq!);
    db.appendAgentEvents(args.taskId, [{ ...event, agent: "codex", ts: Date.now() }], seq);
    received.push(seq!);
    if (seq === 259) caught();
  };
  emit.projection = () => ({ ...ticket, details: false });
  emit.committed = ({ through, rows }) => {
    if (rows) {
      assert.equal(rows.length, 1);
      assert.notEqual(JSON.parse(rows[0].body).kind, "assistant_text");
    }
    assert.equal(db.getTaskRawSeq(args.taskId), through);
    assert.equal(db.eventCursor(args.taskId), through);
    while (received.length < through) received.push(received.length + 1);
    if (through === 259) caught();
  };
  const handle = api.agentRunner("codex").start(args, emit);
  host.attachJournal(binary, () => {}, failed, id);
  assert(host.claim(id));
  const record = host.get(id);
  assert.throws(() => host.finish(randomUUID()), /Unexpected execution identity/);
  const text = { taskId: args.taskId, kind: "assistant_text" as const, payload: { text: "x" } };
  await assert.rejects(() => host.provider(record, undefined, [text, { ...text, sessionId: "another" }]), /Mixed provider/);
  assert.equal(host.progress(id).lastSeq, 1);
  for (let batch = 0; batch < 4; batch++) {
    assert.equal(await host.provider(record, undefined, Array.from({ length: 64 }, () => text)), false);
  }
  // A synchronous control write must stay behind in-flight output and
  // leave the right receipt for each caller.
  const tail = host.provider(record, undefined, [text]);
  assert.equal(host.append(id, { taskId: args.taskId, kind: "question", payload: { requestId: "q", questions: [] } }), 259);
  assert.equal(await tail, false);
  await caughtUp;
  assert.deepEqual(received, Array.from({ length: 259 }, (_, i) => i + 1));
  assert.deepEqual(callbacks, [], "neither ordinary text nor the question re-enters the writer through TypeScript");
  assert.equal(db.getTask(args.taskId)?.pendingInput?.requestId, "q");
  assert.equal(api.store.page(id, 1, [], { ...old, details: false }).commit, undefined);
  assert.equal(db.eventCursor(args.taskId), 259);
  assert.equal(db.conversationPage(args.taskId).cursor, 259);
  const delivery = handle.answer({ requestId: "q", answers: [] });
  const [command] = host.pending(id);
  assert.equal(host.pending(id).length, 0);
  host.settle(id, command.id, "delivered");
  assert.equal(await delivery, true);
  assert.equal(received.at(-1), 260, "the answer is visible before its receipt");
  // Simulate an older, independently retained provider. A pidfd must wake
  // the coordinator even if the process exits before recording completion.
  host.db.prepare("UPDATE executions SET pid=?,identity=? WHERE id=?").run(peer.pid, processIdentity(peer.pid!), id);
  assert.equal(api.store.page(id, 260, []).state, "running");
  peer.kill();
  await handle.done;
  assert.equal(host.progress(id).state, "lost");
  assert.throws(() => host.append(id, text), /Stale execution/);
  host.finish(id);
  assert.equal(host.progress(id).state, "lost", "a late host cannot rewrite a terminal state");
  assert.equal(received.at(-1), 261);
  assert.equal(host.events(id, 260)[0].event.kind, "status");
  const resume = { ...owner.track(args.taskId, id, 261), details: false };
  const prefix = api.store.page(id, 0, [], resume);
  assert.equal(prefix.replayedThrough, 256);
  assert.deepEqual(prefix.rows, [], "committed text remains in Go on recovery");
  const evidence = api.store.page(id, 256, [], resume);
  assert.equal(evidence.replayedThrough, 261);
  assert.equal(JSON.parse(evidence.rows.at(-1)!.body).payload.subtype, "process_exit");
  assert.equal(db.eventCursor(args.taskId), 261);
  assert.equal(api.eraseWorkerOutput(id, "other"), false);
  const retained = new ExecutionStore(directory);
  t.after(() => retained.close());
  const worker = retained.reserve({ taskId: "pinky-worker-demo", agent: "codex", prompt: "Check", cwd: root }, root, process.execPath);
  assert.equal(api.eraseWorkerOutput(worker.id, "demo"), false);
  retained.append(worker.id, { taskId: worker.taskId, kind: "assistant_text", payload: { text: "diagnostic" } });
  retained.append(worker.id, { taskId: worker.taskId, kind: "result", payload: { result: "diagnostic", is_error: false } });
  retained.finish(worker.id);
  const count = retained.events(worker.id, 0).length;
  assert.equal(api.eraseWorkerOutput(worker.id, "demo"), true);
  assert.equal(retained.events(worker.id, 0).length, count);
  assert.doesNotMatch(JSON.stringify(retained.events(worker.id, 0)), /diagnostic/);
  host.db.prepare("DELETE FROM events WHERE execution=? AND seq=2").run(id);
  assert.throws(() => api.store.page(id, 1, [], resume), { code: "JOURNAL_READ_FAILED" });
});
