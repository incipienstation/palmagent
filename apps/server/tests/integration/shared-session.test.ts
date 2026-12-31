import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, linkSync, symlinkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { AGENT_HOOK_STOPPED, taskTitle } from "@palmagent/shared";
import type { SharedSessionConnection, SharedSessionEvent, SharedSessionSnapshot } from "../../src/modules/agents/api.js";
import { createTaskService } from "../../src/composition/task-service.js";
import { Db } from "../../src/composition/database.js";
import { createAttachmentStorage } from "../../src/composition/attachments.js";
import { Hub } from "../../src/platform/events/hub.js";
import { InProcessBackend } from "../../src/modules/agents/adapters/outbound/inproc-backend.js";
import { LocalNativeSessionAdapter } from "../../src/modules/tasks/adapters/outbound/native-session-adapter.js";
import { LocalRepositoryPaths } from "../../src/modules/spaces/adapters/outbound/repository-paths.js";
import { readReplyFile, readReplyImage, readReplyVisualization, taskPreviews } from "../../src/modules/tasks/adapters/outbound/task-previews.js";
import { stageImageFile } from "../../src/modules/tasks/adapters/outbound/image-delivery.js";
import { NodeIdentifierGenerator } from "../../src/platform/process/id-generator.js";
import { ProcessSupervisor } from "../../src/modules/agents/adapters/outbound/supervisor.js";
import { WorktreeManager } from "../../src/modules/spaces/adapters/outbound/worktree.js";

async function eventually(check: () => boolean) {
  for (let n = 0; n < 100; n++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.ok(check(), "condition did not settle");
}
async function setup(t: test.TestContext, preview = false) {
  const dir = mkdtempSync(join(tmpdir(), "palmagent-shared-test-"));
  const home = join(dir, "provider"), cwd = join(dir, "workspace"), sessionId = "00000000-0000-4000-8000-000000000001";
  mkdirSync(cwd);
  const transcript = join(home, "sessions/2026/01/01", `rollout-fixture-${sessionId}.jsonl`);
  mkdirSync(dirname(transcript), { recursive: true });
  writeFileSync(transcript, JSON.stringify({ type: "session_meta", payload: { id: sessionId, cwd } }) + "\n");
  const db = new Db(join(dir, "palmagent.db"));
  const native = new LocalNativeSessionAdapter(db.path);
  native.home = () => home;
  native.readTitles = async () => new Map();
  native.sharedSocket = () => join(dir, "native.sock");
  const writer = spawn(process.execPath, ["-e", "process.title = 'codex'; setInterval(() => {}, 1000); process.send('ready')"],
    { argv0: "codex", stdio: ["ignore", "ignore", "ignore", "ipc"] });
  // spawn fires before Node finishes initializing its /proc command line.
  await once(writer, "message");
  const snapshot: SharedSessionSnapshot = { historyMode: "legacy", status: "running", turnId: "native-turn", model: "fixture" };
  const sent: string[] = [], decisions: string[] = [];
  const sentSettings: Array<Parameters<SharedSessionConnection["send"]>[4]> = [];
  let unavailable = false, ack: "delivered" | "unknown" | "rejected" = "delivered", interruptCount = 0, opens = 0;
  const events: SharedSessionEvent[] = [];
  let taskId = "";
  const event = (key: string, kind: "assistant_text" | "output_image" | "result" | "tool_result" | "status" | "error", payload: any) => events.push({ key, event: { taskId, sessionId, kind, payload } });
  const services: ReturnType<typeof createTaskService>[] = [];
  const make = async () => {
    const backend = new InProcessBackend();
    backend.agentRunner = () => { throw new Error("A shared session must not start a second writer"); };
    const service = createTaskService(db, new Hub(), new ProcessSupervisor(1), backend, new WorktreeManager(), createAttachmentStorage(db), new LocalRepositoryPaths(), native, new NodeIdentifierGenerator(), undefined, undefined, undefined, {
      ...taskPreviews,
      readReplyFile: (cwd, path, session, worker) => readReplyFile(cwd, path, session, worker, join(dir, "sandbox")),
      readReplyVisualization: path => readReplyVisualization(path, join(dir, "sandbox")),
      readReplyImage: path => readReplyImage(path, join(dir, "sandbox")),
    });
    service.sharedSessions = { connect: async request => {
      opens++; taskId = request.taskId;
      const connection: SharedSessionConnection = {
        snapshot: async () => { if (unavailable) throw new Error("connection lost"); return { ...snapshot }; },
        history: async () => [...events],
        send: async (text, _images, _id, _skills, settings) => {
          sent.push(text); sentSettings.push(settings); snapshot.status = "running";
          if (ack === "delivered" && settings) { snapshot.model = settings.model; snapshot.effort = settings.effort; }
          return ack;
        },
        interrupt: async () => { interruptCount++; snapshot.status = "idle"; event("stopped", "result", { is_error: true, subtype: "interrupted" }); return true; },
        approve: async (_id, decision) => { decisions.push(decision); delete snapshot.approval; return true; },
        answer: async () => { delete snapshot.question; return true; },
        close() {},
      };
      return connection;
    } };
    services.push(service); await service.init(); return service;
  };
  t.after(async () => {
    for (const service of services) service.beginShutdown();
    writer.kill(); await once(writer, "close"); db.close(); rmSync(dir, { recursive: true, force: true });
  });
  const service = await make();
  const connector = service.sharedSessions;
  if (preview) service.sharedSessions = undefined;
  const task = await service.dispatchSession({ agent: "codex", sessionId, cwd, home, waitPid: writer.pid! });
  const enableConnection = () => { service.sharedSessions = connector; };
  const refresh = async (target = service) => { target.reconcileLocalSessions(); await new Promise(resolve => setTimeout(resolve, 20)); };
  return { service, task, writer, db, dispatch: () => service.dispatchSession({ agent: "codex", sessionId, cwd, home, waitPid: writer.pid! }), snapshot, sent, sentSettings, decisions, event, make, refresh, enableConnection, setUnavailable: (value: boolean) => { unavailable = value; }, setAck: (value: typeof ack) => { ack = value; }, clearEvents: () => { events.length = 0; }, get opens() { return opens; }, get interruptCount() { return interruptCount; } };
}

test("shared tool input_image output is visible and deduplicated across reconnects", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=";
  const home = f.task.sessionControl!.home, path = join(home, "temporary.png");
  writeFileSync(path, Buffer.from(png, "base64"));
  const staged = stageImageFile({ agent: "codex", sessionId: f.task.sessionId!, home, cwd: f.task.worktreePath! }, path);
  rmSync(path);
  f.event("image-tool", "tool_result", { tool_use_id: "preview", content: [{ type: "text", text: `![Image](sandbox:${staged.path})` }, { type: "input_image", image_url: `data:image/png;base64,${png}` }] });
  await f.refresh();
  assert.ok(f.db.deliveredImageId(id, path), "the tool result registers the image before any reader opens it");
  // Some providers expose only the assistant's streamed link.
  writeFileSync(path, Buffer.from(png, "base64"));
  const revised = stageImageFile({ agent: "codex", sessionId: f.task.sessionId!, home, cwd: f.task.worktreePath! }, path);
  rmSync(path);
  f.event("delta/1", "assistant_text", { text: revised.path.slice(0, 8), messageId: "reply" });
  f.event("delta/2", "assistant_text", { text: revised.path.slice(8), messageId: "reply" });
  await f.refresh();
  assert.ok(f.db.deliveredImageId(id, revised.path));
  const rows = () => f.db.eventsAfterSeq(id, 0).filter(row => ["tool_result", "output_image"].includes(row.event.kind));
  assert.deepEqual(rows().map(row => row.event.kind), ["tool_result", "output_image"]);
  assert.equal(JSON.stringify(rows()[0].event.payload).includes(png), false);
  assert.deepEqual(rows()[1].event.payload, { mediaType: "image/png", data: png, width: 1, height: 1, tool_use_id: "preview" });
  f.service.beginShutdown();
  const restarted = await f.make();
  await f.refresh(restarted);
  assert.equal(rows().length, 2);
});

test("replies retain the linked and generated image versions before any preview opens", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId, cwd = f.task.worktreePath!;
  const name = "result 1.png", path = join(cwd, name);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=", "base64");
  const revised = Buffer.concat([png, Buffer.from("revision")]);
  writeFileSync(path, png);
  writeFileSync(join(cwd, "example.png"), png);
  f.event("reply", "assistant_text", { messageId: "reply", text: "See [screenshot](result%20" });
  await f.refresh();
  f.event("reply", "assistant_text", { messageId: "reply", text: "See [screenshot](result%201.png) and the example `![sample](example.png)`." });
  await f.refresh();
  writeFileSync(path, revised);
  f.event("generated", "output_image", { source: "message", path });
  f.event("next", "assistant_text", { messageId: "next", text: "![updated][shot]\n\n[shot]: result%201.png" });
  await f.refresh();
  rmSync(path);
  rmSync(join(cwd, "example.png"));
  const rows = f.db.eventsAfterSeq(id, 0);
  const replies = rows.filter(row => row.event.kind === "assistant_text");
  const first = replies[0].seq, second = replies.at(-1)!.seq;
  const generated = rows.find(row => row.event.kind === "output_image")!.seq;
  assert.deepEqual((await f.service.readTaskImage(id, name, first)).bytes, png);
  assert.deepEqual((await f.service.readTaskImage(id, name, second)).bytes, revised);
  assert.deepEqual((await f.service.readTaskImage(id, path, generated)).bytes, revised);
  await assert.rejects(f.service.readTaskImage(id, "example.png", first), /unavailable/);
});

test("recorded replies retain final exported images without inspection or native history", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  const { home } = f.task.sessionControl!;
  const transcript = join(home, "sessions/2026/01/01", `rollout-fixture-${f.task.sessionId}.jsonl`);
  const dir = join(dirname(home), "sandbox");
  mkdirSync(dir);
  const path = join(dir, "answer.png"), animation = join(dir, "animation.gif"), alias = join(dir, "alias.png");
  const unlinked = join(dir, "unlinked.png"), outside = join(home, "outside.png"), hardlink = join(dir, "hardlink.png");
  const data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=";
  const png = Buffer.from(data, "base64"), changed = Buffer.concat([png, Buffer.from("changed")]);
  const gif = Buffer.from("R0lGODlhAQABAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAQABAAAIBAABBAQAIfkEAQoAAQAsAAAAAAEAAQCBAAD/AAAAAAAAAAAACAQAAQQEADs=", "base64");
  writeFileSync(path, png);
  writeFileSync(animation, gif);
  writeFileSync(unlinked, png);
  writeFileSync(outside, png);
  linkSync(outside, hardlink);
  symlinkSync(path, alias);
  f.event("inspected", "tool_result", { tool_use_id: "preview", content: [{ type: "input_image", image_url: `data:image/png;base64,${data}` }] });
  await f.refresh();
  writeFileSync(path, changed);
  rmSync(transcript);
  const text = [path, animation, alias, hardlink, outside].map(p => `![shot](sandbox:${p})`).join("\n");
  // A synthesized reply may have no provider message ID or saved native transcript.
  f.event("proof", "assistant_text", { text });
  await f.refresh();
  const key = f.db.eventsAfterSeq(id, 0).find(row => row.event.kind === "assistant_text")!.seq;
  await eventually(() => !!f.db.deliveredImageId(id, JSON.stringify([key, path])));
  await assert.rejects(f.service.readTaskImage(id, path), /unavailable/);
  await assert.rejects(f.service.readTaskImage(id, path, key + 1), /unavailable/);
  await assert.rejects(f.service.readTaskImage(id, unlinked, key), /unavailable/);
  await assert.rejects(f.service.readTaskImage(id, alias, key), /unavailable/);
  await assert.rejects(f.service.readTaskImage(id, hardlink, key), /unavailable/);
  await assert.rejects(f.service.readTaskImage(id, outside, key), /unavailable/);
  rmSync(path);
  rmSync(animation);
  assert.deepEqual((await f.service.readTaskImage(id, path, key)).bytes, changed);
  const stored = await f.service.readTaskImage(id, animation, key);
  assert.equal(stored.mediaType, "image/gif");
  assert.deepEqual(stored.bytes, gif);
  f.service.beginShutdown();
  const restarted = await f.make();
  assert.deepEqual((await restarted.readTaskImage(id, animation, key)).bytes, gif);
});

test("reply files survive cleanup and restart while access stays bound to the recorded link and revision", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId, home = f.task.sessionControl!.home;
  const dir = join(dirname(home), "sandbox"), session = join(home, "generated_images", f.task.sessionId!);
  mkdirSync(dir);
  mkdirSync(session, { recursive: true });
  const pdf = join(dir, "report 1.pdf"), other = join(dir, "other.pdf"), outside = join(home, "outside.pdf");
  const alias = join(dir, "alias.pdf"), hard = join(dir, "hard.pdf"), sheet = join(session, "data.xlsx");
  const archive = join(f.task.worktreePath!, "files.zip"), lazy = join(dir, "later.docx");
  for (const file of [pdf, other, outside, sheet, archive]) writeFileSync(file, "first");
  symlinkSync(pdf, alias);
  linkSync(outside, hard);
  const link = (path: string) => `[File](sandbox:${encodeURI(path)})`;
  const links = [pdf, sheet, alias, hard, outside, lazy].map(link);
  f.event("report", "assistant_text", { messageId: "report", text: [...links, "[Archive](files.zip)", "`" + link(other) + "`"].join("\n") });
  await f.refresh();
  writeFileSync(pdf, "second");
  f.event("revised", "assistant_text", { messageId: "revised", text: link(pdf) });
  await f.refresh();
  const [first, second] = f.db.eventsAfterSeq(id, 0).filter(row => row.event.kind === "assistant_text").map(row => row.seq);
  for (const file of [other, outside, alias, hard, lazy]) await assert.rejects(f.service.inspectTaskFile(id, file, first), /unavailable/);
  await assert.rejects(f.service.inspectTaskFile(id, pdf), /unavailable/);
  await assert.rejects(f.service.inspectTaskFile(id, sheet, second), /unavailable/);
  for (const file of [pdf, sheet, archive]) rmSync(file);
  f.service.beginShutdown();
  const service = await f.make();
  const original = await service.inspectTaskFile(id, pdf, first);
  assert.equal(original.name, "report 1.pdf");
  assert.equal(original.pdf, true);
  await assert.rejects(service.downloadTaskFile(id, pdf, original.revision, second), /changed/);
  await assert.rejects(service.downloadTaskFile(id, pdf, original.revision), /unavailable/);
  writeFileSync(lazy, "restored");
  for (const file of [pdf, sheet, "files.zip", lazy]) {
    const { revision } = await service.inspectTaskFile(id, file, first);
    const download = await service.downloadTaskFile(id, file, revision, first);
    assert.equal(await new Response(download.body).text(), file === lazy ? "restored" : "first");
  }
});

test("only the recorded sandbox HTML link opens an exported visualization", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  const dir = join(dirname(f.task.sessionControl!.home), "sandbox");
  mkdirSync(dir);
  const path = join(dir, "report 1.html"), alias = join(dir, "alias.html"), example = join(dir, "example.html");
  const outside = join(dirname(dir), "outside.html"), hardlink = join(dir, "hardlink.html");
  const html = "<button>Compare</button>";
  for (const file of [path, example, outside]) writeFileSync(file, html);
  symlinkSync(path, alias);
  linkSync(outside, hardlink);
  const links = [path, alias, outside, hardlink].map(file => `[Preview](sandbox:${encodeURI(file)})`);
  f.event("report", "assistant_text", { text: [...links, "`[Example](sandbox:" + example + ")`"].join("\n") });
  await f.refresh();
  const key = f.db.eventsAfterSeq(id, 0).find(row => row.event.kind === "assistant_text")!.seq;
  const preview = (file: string, message?: number) => f.service.readTaskVisualization(id, file, message);
  assert.equal(new TextDecoder().decode(await preview(path, key)), html);
  await assert.rejects(preview(path), /unavailable/);
  await assert.rejects(preview(path, key + 1), /unavailable/);
  await assert.rejects(f.service.inspectTaskFile(id, path), /unavailable/);
  for (const file of [example, outside, alias, hardlink]) await assert.rejects(preview(file, key), /unavailable/);
  writeFileSync(path, Buffer.alloc(5 * 1024 * 1024 + 1));
  await assert.rejects(preview(path, key), /preview limit/);
});

test("dispatch joins the live writer; browser input, questions and stop use that connection", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.snapshot.title = null;
  f.snapshot.firstPrompt = "First line\nMore detail";
  await f.refresh();
  assert.equal(taskTitle(f.task), "First line");
  f.snapshot.title = "Provider title";
  await f.refresh();
  assert.equal(taskTitle(f.task), "Provider title");
  f.service.rename(id, "My title");
  f.snapshot.title = "Later provider rename";
  await f.refresh();
  assert.equal(f.db.getTask(id)?.providerTitle, "Later provider rename");
  assert.equal(taskTitle(f.db.getTask(id)!), "My title");
  assert.equal(f.task.sessionControl?.owner, "shared");
  assert.equal(f.task.status, "running");
  assert.equal(f.writer.exitCode, null);
  f.service.submitMessage(id, { clientMessageId: "message-1", text: "Continue from my phone", mode: "send", expectedRunId: f.service.messages.state(id).runId });
  await eventually(() => f.service.messages.state(id).messages[0]?.status === "delivered");
  assert.deepEqual(f.sent, ["Continue from my phone"]);
  f.snapshot.question = { requestId: "question-1", questions: [{ id: "choice", question: "Choose", options: [] }] };
  await f.refresh(); assert.equal(f.task.status, "awaiting_input");
  await f.service.answer(id, { requestId: "question-1", answers: [{ questionId: "choice", question: "Choose", selected: ["yes"] }] });
  assert.equal(f.task.pendingInput, undefined);
  f.snapshot.approval = { requestId: "approval-1", tool: "bash" };
  await f.refresh();
  assert.throws(() => f.service.approve(id, "approve", undefined, "older-request"), /no longer pending/);
  assert.deepEqual(f.decisions, []);
  await f.service.approve(id, "deny", undefined, "approval-1");
  assert.deepEqual(f.decisions, ["deny"]);
  await f.service.stop(id);
  assert.equal(f.interruptCount, 1); assert.equal(f.writer.exitCode, null);
  assert.equal(f.task.status, "idle"); assert.equal(f.task.interrupted, true);
  assert.equal(f.task.sessionControl?.owner, "shared");
  assert.match(f.service.handoff(id).command, /'--remote' 'unix:\/\/.*native.sock'/);
});

test("Stop with no pending messages allows a later queue submission without Resume", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  await f.service.stop(id);
  assert.equal(f.task.status, "idle");
  assert.equal(f.service.messages.snapshot(id).paused, false);
  f.service.submitMessage(id, { clientMessageId: "after-stop", text: "New work", mode: "queue", expectedRunId: null });
  await eventually(() => f.service.messages.state(id).messages[0]?.status === "delivered");
  assert.deepEqual(f.sent, ["New work"]);
});

test("Stop with pending messages still requires Resume even after adding more", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.service.submitMessage(id, { clientMessageId: "before-stop", text: "Held work", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  await f.service.stop(id);
  f.service.submitMessage(id, { clientMessageId: "after-stop", text: "Later work", mode: "queue", expectedRunId: null });
  assert.equal(f.service.messages.snapshot(id).paused, true);
  assert.deepEqual(f.sent, []);
  f.service.resumeQueue(id);
  await eventually(() => f.sent.length === 1);
  assert.deepEqual(f.sent, ["Held work"]);
});

test("reconnect deduplicates history and never replays an unconfirmed message", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.event("item-1", "assistant_text", { text: "Saved response", messageId: "item-1" });
  await f.refresh(); await f.refresh();
  assert.equal(f.db.eventsAfterSeq(id, 0).filter(row => row.event.kind === "assistant_text").length, 1);
  f.setAck("unknown");
  f.service.submitMessage(id, { clientMessageId: "message-2", text: "Only once", mode: "send", expectedRunId: f.service.messages.state(id).runId });
  await eventually(() => f.service.messages.state(id).messages[0]?.status === "unknown");
  f.service.beginShutdown();
  const restarted = await f.make();
  await eventually(() => restarted.getTask(id).sessionControl?.connection === "connected");
  await f.refresh(restarted);
  assert.equal(f.db.eventsAfterSeq(id, 0).filter(row => row.event.kind === "assistant_text").length, 1);
  assert.deepEqual(f.sent, ["Only once"]);
  assert.equal(restarted.messages.state(id).paused, true);
  assert.equal(restarted.getTask(id).sessionControl?.owner, "shared");
  assert.equal(f.writer.exitCode, null);
});

test("connection loss fails closed and queued input waits for the existing turn", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.service.submitMessage(id, { clientMessageId: "message-3", text: "Next turn", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  assert.equal(f.sent.length, 0);
  f.snapshot.status = "idle"; f.event("turn-completed", "result", { is_error: false, subtype: "completed" });
  await f.refresh(); await eventually(() => f.sent.length === 1);
  f.setUnavailable(true); await f.refresh();
  assert.equal(f.task.sessionControl?.owner, "shared");
  assert.equal(f.task.sessionControl?.connection, "reconnecting");
  await assert.rejects(f.dispatch(), /connection lost/);
  assert.equal(f.task.sessionControl?.recheck, "recent");
  assert.throws(() => f.service.followup(id, "Must not start another process"), /reconnecting/);
  assert.equal(f.writer.exitCode, null);
});

for (const preview of [false, true]) test(`a stopped hook survives reconnect with ${preview ? "transcript" : "provider"} history and pauses queued work`, { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t, preview), id = f.task.taskId;
  if (preview) { await f.refresh(); f.enableConnection(); await f.refresh(); }
  f.service.submitMessage(id, { clientMessageId: "after-hook-stop", text: "Next work", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  f.event("hook-stop", "error", { code: AGENT_HOOK_STOPPED, turnId: "native-turn", message: "Task recovery is unavailable." });
  await f.refresh();
  assert.equal(f.db.getTask(id)?.sessionControl?.stoppedHook?.turnId, "native-turn");
  f.event("completed", "result", { turnId: "native-turn", is_error: false, subtype: "completed" });
  f.snapshot.status = "idle";
  await f.refresh();
  assert.equal(f.service.messages.state(id).paused, true);
  assert.equal(f.task.interrupted, true);
  assert.deepEqual(f.sent, []);
  const result = f.db.eventsAfterSeq(id, 0).filter(row => row.event.kind === "result").at(-1)!.event.payload as Record<string, unknown>;
  assert.equal(result.is_error, true);
  assert.equal(result.providerStatus, "completed");
  assert.ok(f.db.eventsAfterSeq(id, 0).some(row => row.event.kind === "error" && (row.event.payload as { code: string }).code === AGENT_HOOK_STOPPED));
  f.service.beginShutdown(); f.clearEvents();
  f.event("completed", "result", { turnId: "native-turn", is_error: false, subtype: "completed" });
  const restarted = await f.make(); await f.refresh(restarted);
  assert.equal(restarted.getTask(id).interrupted, true);
  assert.equal(restarted.messages.state(id).paused, true);
  assert.deepEqual(f.sent, []);
  f.snapshot.turnId = "next-turn"; f.snapshot.status = "running"; f.clearEvents();
  await f.refresh(restarted);
  f.snapshot.status = "idle";
  f.event("next-completed", "result", { turnId: "next-turn", is_error: false, subtype: "completed" });
  await f.refresh(restarted);
  assert.equal(restarted.getTask(id).interrupted, false, "a hook stop must not poison another native turn");
});

test("a failed latest turn does not drain the queue after an earlier success", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.event("old-success", "result", { is_error: false });
  f.service.submitMessage(id, { clientMessageId: "message-4", text: "Wait for success", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  f.event("latest-failure", "result", { is_error: true });
  f.snapshot.status = "idle";
  await f.refresh();
  assert.equal(f.service.messages.state(id).paused, true);
  assert.deepEqual(f.sent, []);
});

test("an explicit rejection is retained without claiming an unknown delivery", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.snapshot.status = "idle"; f.event("first-completed", "result", { is_error: false });
  await f.refresh(); f.setAck("rejected");
  f.service.submitMessage(id, { clientMessageId: "message-5", text: "Rejected input", mode: "send", expectedRunId: null });
  await eventually(() => f.service.messages.state(id).messages[0]?.status === "rejected");
  assert.equal(f.service.messages.state(id).paused, true);
});

test("completion received before the idle snapshot still releases the waiting queue", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.service.submitMessage(id, { clientMessageId: "message-6", text: "After the current turn", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  f.event("racing-completion", "result", { turnId: "native-turn", is_error: false });
  await f.refresh(); // The provider has emitted completion but its status read was still active.
  f.clearEvents();
  f.snapshot.status = "idle";
  await f.refresh();
  await eventually(() => f.sent.length === 1);
  assert.equal(f.service.messages.state(id).paused, false);
});

test("a result for an older native turn cannot finish the newly active turn", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.event("older-result", "result", { turnId: "native-turn", is_error: false });
  f.snapshot.turnId = "new-native-turn";
  await f.refresh();
  f.service.submitMessage(id, { clientMessageId: "message-7", text: "Wait for the new turn", mode: "queue", expectedRunId: f.service.messages.state(id).runId });
  f.snapshot.status = "idle";
  await f.refresh();
  assert.deepEqual(f.sent, []);
  f.event("new-result", "result", { turnId: "new-native-turn", is_error: false });
  await f.refresh(); await eventually(() => f.sent.length === 1);
});


test("an already dispatched preview connects automatically without ending its local writer", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t, true);
  assert.equal(f.task.sessionControl?.owner, "returning");
  await f.refresh(); // the old preview has imported its saved transcript
  assert.ok(f.task.sessionControl!.cursor > 0);
  f.snapshot.historyMode = "paginated";
  f.enableConnection();
  await f.refresh();
  assert.equal(f.task.sessionControl?.owner, "shared");
  assert.equal(f.task.sessionControl?.sharedHistory, "transcript");
  assert.equal(f.writer.exitCode, null);
  f.service.submitMessage(f.task.taskId, { clientMessageId: "preview-steer", text: "Send during the local turn", mode: "send", expectedRunId: f.service.messages.state(f.task.taskId).runId });
  await eventually(() => f.sent.length === 1);
});

for (const phase of ["progress", "final", undefined] as const) test(`live ${phase ?? "unknown"} text retains suffixes and uses explicit phases across reconnect and completion`, { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  f.event("stream-item", "assistant_text", { text: "Working", messageId: "stream-item", phase });
  await f.refresh(); f.clearEvents();
  f.event("stream-item", "assistant_text", { text: "Working on it", messageId: "stream-item", phase });
  await f.refresh();
  f.service.beginShutdown();
  const restarted = await f.make();
  await eventually(() => restarted.getTask(id).sessionControl?.connection === "connected");
  f.event("stream-item", "assistant_text", { text: "Working on it now", messageId: "stream-item", phase: "progress" });
  f.event("stream-phase", "status", { subtype: "assistant_message", messageId: "stream-item", phase: "progress" });
  await f.refresh(restarted);
  const texts = f.db.eventsAfterSeq(id, 0).filter(row => row.event.kind === "assistant_text");
  assert.deepEqual(texts.map(row => (row.event.payload as { text: string }).text), ["Working", " on it", " now"]);
  const rows = f.db.conversationPage(id).transcript!;
  const prose = rows.filter(row => row.type === "message" && row.item.kind === "assistant_text");
  assert.equal(prose.length, phase === "final" ? 1 : 0);
  assert.ok(JSON.stringify(phase !== "final"
    ? f.db.conversationDetails(id, rows.find(row => row.type === "activity")!.key) : prose).includes("Working on it now"));
});


test("shared model and effort survive queue persistence and reach only the next turn", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  const settings = { model: "selected-model", effort: "high" };
  f.service.submitMessage(id, { clientMessageId: "configured-next", text: "Next with settings", mode: "queue", expectedRunId: f.service.messages.state(id).runId, settings });
  assert.equal(f.sent.length, 0);
  assert.equal(f.task.model, "fixture");
  f.service.beginShutdown();
  const restarted = await f.make();
  await eventually(() => restarted.getTask(id).sessionControl?.connection === "connected");
  assert.deepEqual(restarted.messages.state(id).messages[0].settings, { ...settings, permission: "managed" });
  f.snapshot.status = "idle"; f.event("configured-completed", "result", { is_error: false, subtype: "completed" });
  await f.refresh(restarted); await eventually(() => f.sent.length === 1);
  assert.deepEqual(f.sentSettings, [settings]);
  await eventually(() => restarted.getTask(id).model === "selected-model");
  assert.equal(restarted.getTask(id).effort, "high");
  assert.equal(restarted.getTask(id).permission, "managed");
});

test("idle shared settings are sent while active overrides and permission changes are rejected", { skip: process.platform !== "linux" }, async t => {
  const f = await setup(t), id = f.task.taskId;
  const active = f.service.messages.state(id).runId;
  assert.throws(() => f.service.submitMessage(id, { clientMessageId: "active-override", text: "No", mode: "send", expectedRunId: active, settings: { effort: "high" } }), /queued messages or the next run/);
  assert.throws(() => f.service.submitMessage(id, { clientMessageId: "permissions", text: "No", mode: "queue", expectedRunId: active, settings: { permission: "danger-full-access" } }), /permissions in the local CLI/);
  f.service.submitMessage(id, { clientMessageId: "guidance", text: "Guide", mode: "send", expectedRunId: active });
  await eventually(() => f.sent.length === 1);
  assert.equal(f.sentSettings[0], undefined);
  await eventually(() => f.service.messages.state(id).messages[0].status === "delivered");
  f.snapshot.status = "idle"; f.event("idle-settings", "result", { is_error: false, subtype: "completed" });
  await f.refresh();
  f.service.submitMessage(id, { clientMessageId: "idle-defaults", text: "Defaults", mode: "send", expectedRunId: null, settings: { model: "", effort: "" } });
  await eventually(() => f.sent.length === 2);
  assert.deepEqual(f.sentSettings[1], { model: "", effort: "" });
});
