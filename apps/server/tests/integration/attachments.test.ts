import { NodeIdentifierGenerator } from "../../src/platform/process/id-generator.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stageImageFile } from "../../src/modules/tasks/adapters/outbound/image-delivery.js";
import { createAttachmentStorage } from "../../src/composition/attachments.js";
import { INPUT_FILE_POLICY, INPUT_IMAGE_POLICY, INPUT_VIDEO_POLICY, AttachmentSchema, type InputAttachment } from "@palmagent/shared";
import { sanitizeImages, uploadedFile } from "../../src/modules/tasks/application/attachments/image-input.js";
import { buildClaudeUserMessage } from "../../src/modules/agents/adapters/outbound/claude-messages.js";
import { ExecutionStore } from "../../src/modules/agents/adapters/outbound/execution-store.js";
import { createInputFiles } from "../../src/modules/agents/adapters/outbound/input-files.js";
import { codexInput } from "../../src/modules/agents/adapters/outbound/codex-interactive.js";
import { Db } from "../../src/composition/database.js";
import { MessageController } from "../../src/modules/tasks/application/use-cases/message-controller.js";

const image = { mediaType: "image/png" as const, data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==" };
function fixture(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "palmagent-attachments-")), path = join(dir, "state.db");
  let db = new Db(path), storage = createAttachmentStorage(db);
  db.insertRepo({ id: "r", name: "Fixture", path: dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["one", "two"]) db.insertTask({ taskId, repoId: "r", agent: "codex", prompt: "Fixture", status: "idle", interrupted: false, permission: "read-only", createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return { get db() { return db; }, get storage() { return storage; }, directory: join(dir, "attachments", "state.db"),
    restart() { db.close(); db = new Db(path); storage = createAttachmentStorage(db); storage.prune(); } };
}

test("private attachments survive restart, deduplicate within a task, and reject cross-task reads", t => {
  const f = fixture(t), [ref] = f.storage.save("one", [image])!;
  assert.deepEqual([ref.width, ref.height], [1, 1]);
  assert.deepEqual(f.storage.save("one", [image, image]), [ref, ref]);
  assert.equal(statSync(join(f.directory, ref.id)).mode & 0o777, 0o600);
  assert.equal(statSync(f.directory).mode & 0o777, 0o700);
  assert.deepEqual(readFileSync(join(f.directory, ref.id)), Buffer.from(image.data, "base64"));
  f.restart();
  assert.deepEqual(f.storage.load("one", [ref]), [image]);
  assert.throws(() => f.storage.read("two", ref.id), /not found/);
  const [other] = f.storage.save("two", [image])!;
  assert.notEqual(other.id, ref.id);
  assert.equal(f.db.attachmentIds().size, 2);
});

test("delivered path versions survive restart and expire with archived attachments", t => {
  const f = fixture(t), dir = join(f.db.path, "..");
  const path = join(dir, "preview.png"), session = { agent: "codex" as const, sessionId: randomUUID(), cwd: dir, home: dir };
  const deliver = (content: Buffer) => {
    writeFileSync(path, content);
    const staged = stageImageFile(session, path);
    unlinkSync(path);
    f.storage.acceptDelivery("one", session, staged.receipt);
    f.storage.acceptDelivery("one", session, staged.receipt);
    return f.storage.deliveredImageId("one", staged.path)!;
  };
  const png = Buffer.from(image.data, "base64"), first = deliver(png);
  const revision = Buffer.concat([png, Buffer.from([0])]), next = deliver(revision);
  assert.notEqual(next, first);
  f.restart();
  assert.equal(f.storage.deliveredImageId("one", path), first);
  assert.deepEqual(f.db.attachmentReferences("one").history, new Set([first, next]));
  assert.deepEqual(f.storage.read("one", next).bytes, revision);
  f.db.setTaskStatus("one", "archived", false, 10);
  createAttachmentStorage(f.db, { ...policy, retentionMs: 100 }, () => 111).prune();
  for (const id of [first, next]) assert.throws(() => f.storage.read("one", id), { code: "gone" });
});

test("invalid batches and missing tasks never leave partially stored images", t => {
  const f = fixture(t);
  for (const invalid of [{ ...image, mediaType: "image/jpeg" }, { ...image, data: Buffer.from("<svg/>").toString("base64") },
    { ...image, data: Buffer.concat([Buffer.from(image.data, "base64"), Buffer.alloc(5 * 1024 * 1024)]).toString("base64") }]) {
    assert.throws(() => f.storage.save("one", [image, invalid]), /Invalid image/);
  }
  assert.throws(() => f.storage.save("one", Array(9).fill(image)), /Too many/);
  assert.throws(() => f.storage.save("missing", [image]), /FOREIGN KEY/);
  assert.equal(f.db.attachmentIds().size, 0);
  assert.deepEqual(readdirSync(f.directory), []);
});

test("missing, modified and symlinked files fail closed; resubmission repairs the stored content", t => {
  const f = fixture(t), [ref] = f.storage.save("one", [image])!, path = join(f.directory, ref.id);
  writeFileSync(path, Buffer.alloc(ref.size));
  assert.throws(() => f.storage.read("one", ref.id), /unavailable/);
  unlinkSync(path);
  symlinkSync(f.db.path, path);
  assert.throws(() => f.storage.read("one", ref.id), /unavailable/);
  unlinkSync(path);
  assert.throws(() => f.storage.read("one", ref.id), /unavailable/);
  assert.deepEqual(f.storage.save("one", [image]), [ref]);
  assert.deepEqual(f.storage.load("one", [ref]), [image]);
});

test("cleanup preserves indexed attachments and removes crash remnants and permanently deleted task files", t => {
  const f = fixture(t), [ref] = f.storage.save("one", [image])!;
  writeFileSync(join(f.directory, randomUUID()), "orphan");
  writeFileSync(join(f.directory, `${randomUUID()}.${randomUUID()}.tmp`), "interrupted write");
  f.storage.prune();
  assert.deepEqual(readdirSync(f.directory), [ref.id]);
  f.db.deleteRepo("r"); f.storage.prune();
  assert.deepEqual(readdirSync(f.directory), []);
});

test("queue stores references, preserves edits and retry identity, and hydrates only the leased editor", t => {
  const f = fixture(t);
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return false; }, settings() { return {}; },
    changed() {}, start() {}, async steer() { return "delivered"; } }, f.storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  const req = { clientMessageId: randomUUID(), mode: "queue" as const, text: "See the attached image(s).", imageOnly: true as const, images: [image], expectedRunId: null };
  const first = c.submit("one", req).messages[0];
  assert.equal(first.imageOnly, true);
  assert.equal(first.images, undefined); assert.equal(first.attachments?.length, 1);
  assert(!JSON.stringify(f.db.readMessageState("one")).includes(image.data));
  assert.deepEqual(c.submit("one", req).messages[0], first);
  const token = randomUUID();
  const edit = c.action("one", first.id, { action: "edit", token, version: 1 }).messages[0];
  assert.deepEqual(edit.images, [image]);
  assert.equal(c.snapshot("one").messages[0].images, undefined);
  assert.throws(() => c.action("one", first.id, { action: "save", token, version: 1, text: "Bad", images: [{ ...image, data: "AAAA" }] }), /Invalid image/);
  assert.equal(c.snapshot("one").messages[0].text, req.text);
  c.action("one", first.id, { action: "save", token, version: 1, text: "No image", images: [] });
  assert.equal(c.snapshot("one").messages[0].attachments, undefined);
  assert.equal(c.snapshot("one").messages[0].imageOnly, undefined);
  assert.throws(() => c.submit("one", { ...req, text: "Different" }), /different content/);
});

test("storage failures reject submission without creating a queue entry", t => {
  const f = fixture(t);
  writeFileSync(join(f.directory, ".."), "unwritable directory");
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return false; }, settings() { return {}; },
    changed() {}, start() {}, async steer() { return "delivered"; } }, f.storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  assert.throws(() => c.submit("one", { clientMessageId: randomUUID(), mode: "queue", text: "Keep draft", expectedRunId: null, images: [image] }));
  assert.deepEqual(c.snapshot("one").messages, []);
  assert.equal(f.db.attachmentIds().size, 0);
});


test("an unreadable queued attachment rejects before execution even after a previous run", t => {
  const f = fixture(t);
  let ready = false;
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return ready; }, settings() { return {}; }, changed() {},
    start(id, message) { f.storage.load(id, message.attachments); }, async steer() { return "delivered"; } }, f.storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  c.beginRun("one"); c.startingRuntime("one"); c.finish("one", false);
  const queued = c.submit("one", { clientMessageId: randomUUID(), mode: "queue", text: "Inspect", expectedRunId: null, images: [image] });
  unlinkSync(join(f.directory, queued.messages[0].attachments![0].id));
  ready = true; c.pump("one");
  assert.equal(c.snapshot("one").messages[0].status, "rejected");
  assert.equal(c.snapshot("one").paused, true);
});

const bytes = Buffer.from(image.data, "base64").length;
const policy = { maxBytes: 1024 * 1024, minFreeBytes: 0, unusedGraceMs: 1000, retentionMs: 0 };
function remember(db: Db, taskId: string, attachments: ReturnType<ReturnType<typeof createAttachmentStorage>["save"]>) {
  db.appendAgentEvents(taskId, [{ taskId, agent: "codex", kind: "status", ts: 1,
    payload: { subtype: "followup", attachments } }]);
}

test("capacity charges actual files and unique content; quota failure rolls back the whole batch", t => {
  const f = fixture(t), storage = createAttachmentStorage(f.db, { ...policy, maxBytes: bytes });
  const [ref] = storage.save("one", [image, image])!;
  assert.deepEqual(storage.save("one", [image]), [ref]);
  assert.throws(() => storage.save("two", [image]), { code: "insufficient_storage" });
  assert.equal(f.db.attachmentIds().size, 1);
  assert.deepEqual(storage.load("one", [ref]), [image]);
  assert.equal(storage.save("two", undefined), undefined);
  f.db.deleteAttachment(ref.id);
  // Unindexed or failed-deletion files still consume real capacity.
  assert.throws(() => storage.save("two", [image]), { code: "insufficient_storage" });
  storage.prune();
  const different = { ...image, data: Buffer.concat([Buffer.from(image.data, "base64"), Buffer.from([0])]).toString("base64") };
  assert.throws(() => storage.save("two", [image, different]), { code: "insufficient_storage" });
  assert.equal(f.db.attachmentIds().size, 0);
  assert.deepEqual(readdirSync(f.directory), []);
  assert.equal(storage.save("two", [image])?.length, 1);
});

test("disk reserve rejects writes and queue submission without discarding an existing edit", t => {
  const f = fixture(t);
  const storage = createAttachmentStorage(f.db, { ...policy, minFreeBytes: Number.MAX_SAFE_INTEGER });
  const [ref] = f.storage.save("one", [image])!;
  assert.deepEqual(storage.save("one", [image]), [ref]);
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return false; }, settings() { return {}; },
    changed() {}, start() {}, async steer() { return "delivered"; } }, storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  assert.throws(() => c.submit("two", { clientMessageId: randomUUID(), mode: "queue", text: "Keep draft", expectedRunId: null, images: [image] }), { code: "insufficient_storage" });
  assert.deepEqual(c.snapshot("two").messages, []);
  const entry = c.submit("two", { clientMessageId: randomUUID(), mode: "queue", text: "Original", expectedRunId: null }).messages[0];
  const token = randomUUID();
  c.action("two", entry.id, { action: "edit", token, version: 1 });
  assert.throws(() => c.action("two", entry.id, { action: "save", token, version: 1, text: "New", images: [image] }), { code: "insufficient_storage" });
  assert.equal(c.snapshot("two").messages[0].text, "Original");
  assert.equal(f.db.readMessageState("two")?.messages[0].editToken, token);
});

test("unused cleanup waits a full observed grace period, survives restart, and protects history", t => {
  const f = fixture(t); let now = 1000;
  let storage = createAttachmentStorage(f.db, policy, () => now);
  const [unused] = storage.save("one", [image])!, [used] = storage.save("two", [image])!;
  remember(f.db, "two", [used]);
  storage.prune(); now += 999; storage.prune();
  assert.equal(storage.read("one", unused.id).bytes.length, bytes);
  f.restart(); storage = createAttachmentStorage(f.db, policy, () => now);
  now++; storage.prune();
  assert.throws(() => storage.read("one", unused.id), { code: "not_found" });
  assert.deepEqual(readdirSync(f.directory), [used.id]);
  now += 100_000; storage.prune();
  assert.deepEqual(storage.load("two", [used]), [image]);
});

test("resubmission resets the unused grace period before the reference is committed", t => {
  const f = fixture(t); let now = 1000;
  const storage = createAttachmentStorage(f.db, policy, () => now);
  const [ref] = storage.save("one", [image])!;
  storage.prune(); now += 1000;
  assert.deepEqual(storage.save("one", [image]), [ref]);
  storage.prune();
  remember(f.db, "one", [ref]); now += 2000; storage.prune();
  assert.deepEqual(storage.load("one", [ref]), [image]);
});

test("pending and recoverable messages survive archived retention; cancelled references become unused", t => {
  const f = fixture(t); let now = 10_000;
  const storage = createAttachmentStorage(f.db, { ...policy, retentionMs: 1000 }, () => now);
  const [ref] = storage.save("one", [image])!;
  f.db.setTaskStatus("one", "archived", false, 1);
  for (const status of ["queued", "sending", "rejected", "unknown"] as const) {
    f.db.writeMessageState("one", { revision: 1, runId: null, paused: true, messages: [{ id: "m", version: 1,
      mode: "queue", text: "Recover me", fingerprint: "f", status, attachments: [ref], editingUntil: now + 1000 }] });
    storage.prune(); now += 2000; storage.prune();
    assert.deepEqual(storage.load("one", [ref]), [image]);
  }
  const state = f.db.readMessageState("one")!; state.messages[0].status = "cancelled"; f.db.writeMessageState("one", state);
  storage.prune(); now += 1000; storage.prune();
  assert.throws(() => storage.read("one", ref.id), { code: "not_found" });
});

test("retention is opt-in, only expires archived history, and keeps durable tombstones", t => {
  const f = fixture(t); let now = 10_000;
  const [archived] = f.storage.save("one", [image])!, [active] = f.storage.save("two", [image])!;
  remember(f.db, "one", [archived]); remember(f.db, "two", [active]);
  f.db.setTaskStatus("one", "archived", false, now);
  const disabled = createAttachmentStorage(f.db, policy, () => now);
  disabled.prune(); assert.deepEqual(disabled.load("one", [archived]), [image]);
  const enabled = createAttachmentStorage(f.db, { ...policy, retentionMs: 1000 }, () => now);
  now += 999; enabled.prune(); assert.deepEqual(enabled.load("one", [archived]), [image]);
  now++; enabled.prune();
  assert.throws(() => enabled.read("one", archived.id), { code: "gone" });
  assert.deepEqual(readdirSync(f.directory), [active.id]);
  assert.deepEqual(enabled.load("two", [active]), [image]);
  f.restart(); // Disabling retention must not turn an expired image into an unexplained 404.
  assert.throws(() => f.storage.read("one", archived.id), { code: "gone" });
  assert.throws(() => f.storage.read("two", archived.id), { code: "not_found" });
  assert.deepEqual(f.storage.save("one", [image]), [archived]);
  assert.deepEqual(f.storage.load("one", [archived]), [image]);
});

test("periodic maintenance collects unused files and stops when the database closes", t => {
  const f = fixture(t); let now = 1000;
  t.mock.timers.enable({ apis: ["setInterval"] });
  const storage = createAttachmentStorage(f.db, policy, () => now);
  t.after(() => storage.close());
  const [ref] = storage.save("one", [image])!;
  storage.start(); now += 1000;
  t.mock.timers.tick(60 * 60 * 1000);
  assert.throws(() => storage.read("one", ref.id), { code: "not_found" });
  f.db.close();
  assert.doesNotThrow(() => t.mock.timers.tick(60 * 60 * 1000));
});

test("interrupted expiration denies access durably and charges bytes until deletion succeeds", t => {
  const f = fixture(t);
  const [ref] = f.storage.save("one", [image])!;
  remember(f.db, "one", [ref]); f.db.setTaskStatus("one", "archived", false, 1);
  const storage = createAttachmentStorage(f.db, { ...policy, maxBytes: bytes, retentionMs: 1000 }, () => 5000);
  const inventory = f.db.attachmentInventory.bind(f.db); let calls = 0;
  const failure = t.mock.method(f.db, "attachmentInventory", () => { if (++calls === 2) throw new Error("Interrupted before unlink"); return inventory(); });
  const warning = t.mock.method(console, "warn", () => {});
  storage.prune();
  assert.equal(warning.mock.callCount(), 1);
  assert.throws(() => storage.read("one", ref.id), { code: "gone" });
  assert.deepEqual(readFileSync(join(f.directory, ref.id)), Buffer.from(image.data, "base64"));
  assert.throws(() => storage.save("two", [image]), { code: "insufficient_storage" });
  failure.mock.restore(); f.restart();
  assert.throws(() => f.storage.read("one", ref.id), { code: "gone" });
  assert.deepEqual(readdirSync(f.directory), []);
  assert.equal(createAttachmentStorage(f.db, { ...policy, maxBytes: bytes }).save("two", [image])?.length, 1);
});


test("existing attachment indexes gain lifecycle metadata without migrating image content", t => {
  const f = fixture(t), [ref] = f.storage.save("one", [image])!;
  remember(f.db, "one", [ref]);
  const path = f.db.path; f.db.close();
  const legacy = new Database(path);
  legacy.exec("ALTER TABLE attachments DROP COLUMN unused_since; ALTER TABLE attachments DROP COLUMN expired_at");
  legacy.close(); f.restart();
  assert.deepEqual(f.storage.load("one", [ref]), [image]);
  assert.equal(f.db.attachment("one", ref.id)?.expiredAt, null);
  assert.equal(f.db.attachment("one", ref.id)?.unusedSince, null);
});

test("atomic repairs reserve a temporary copy and release its allocation before the next image", t => {
  const f = fixture(t), [ref] = f.storage.save("one", [image])!;
  writeFileSync(join(f.directory, ref.id), Buffer.alloc(bytes));
  const full = createAttachmentStorage(f.db, { ...policy, maxBytes: bytes });
  assert.throws(() => full.save("one", [image]), { code: "insufficient_storage" });
  const different = { ...image, data: Buffer.concat([Buffer.from(image.data, "base64"), Buffer.from([0])]).toString("base64") };
  const room = createAttachmentStorage(f.db, { ...policy, maxBytes: bytes * 2 + 1 });
  const refs = room.save("one", [image, different])!;
  assert.deepEqual(room.load("one", refs), [image, different]);
});


const video: InputAttachment = { mediaType: "video/webm", data: readFileSync(new URL("../../../web/tests/fixtures/blue-video.webm", import.meta.url)).toString("base64"),
  video: { duration: 4, frames: [{ timestamp: 0, image }, { timestamp: 3, image }] } };

test("video originals and sampled frames survive restart, queue edits, and history retention", t => {
  const f = fixture(t);
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return false; }, settings() { return {}; },
    changed() {}, start() {}, async steer() { return "delivered"; } }, f.storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  const message = c.submit("one", { clientMessageId: randomUUID(), mode: "queue", text: "Review the clip", images: [video, image], expectedRunId: null }).messages[0];
  const refs = message.attachments!;
  assert(AttachmentSchema.safeParse(refs[0]).success);
  assert.equal(f.db.attachmentIds().size, 2); // repeated frames reuse the same private raster
  assert(!JSON.stringify(f.db.readMessageState("one")).includes(video.data));
  assert.deepEqual(c.action("one", message.id, { action: "edit", token: randomUUID(), version: 1 }).messages[0].images, [video, image]);
  assert.throws(() => f.storage.read("two", refs[0].video!.frames[0].id), { code: "not_found" });
  remember(f.db, "one", refs); f.restart();
  assert.deepEqual(f.storage.load("one", refs), [video, image]);
  let now = 10_000;
  const storage = createAttachmentStorage(f.db, { ...policy, retentionMs: 1000 }, () => now);
  storage.prune(); now += 2000; storage.prune();
  assert.deepEqual(storage.load("one", refs), [video, image]);
  f.db.writeMessageState("one", { revision: 1, runId: null, paused: false, messages: [] });
  f.db.setTaskStatus("one", "archived", false, 1); storage.prune();
  for (const id of [refs[0].id, refs[0].video!.frames[0].id]) assert.throws(() => storage.read("one", id), { code: "gone" });
});

test("video validation rejects MIME spoofing, unbounded or unordered frames, and oversized originals atomically", t => {
  const f = fixture(t), metadata = video.video!;
  for (const invalid of [
    { ...video, mediaType: "video/mp4" }, { ...video, data: image.data }, { ...video, video: undefined },
    { ...video, video: { ...metadata, frames: [] } },
    { ...video, video: { ...metadata, frames: Array(9).fill(metadata.frames[0]) } },
    { ...video, video: { ...metadata, frames: [{ timestamp: 5, image }] } },
    { ...video, video: { ...metadata, frames: [{ timestamp: 2, image }, { timestamp: 1, image }] } },
    { ...video, video: { ...metadata, frames: [{ timestamp: 0, image: { ...image, data: video.data } }] } },
    { ...video, data: Buffer.concat([Buffer.from(video.data, "base64"), Buffer.alloc(INPUT_VIDEO_POLICY.maxBytes)]).toString("base64") },
  ]) assert.throws(() => f.storage.save("one", [image, invalid]), /Invalid video/);
  assert.equal(f.db.attachmentIds().size, 0);
  const normalized = sanitizeImages([video, image])!;
  assert.equal(normalized[0].data, video.data);
  assert.deepEqual(normalized[0].video!.frames.map(frame => frame.timestamp), [0, 3]);
  assert.deepEqual(normalized[0].video!.frames[0].image, { ...image, width: 1, height: 1 });
  const storage = createAttachmentStorage(f.db, { ...policy, maxBytes: Buffer.from(video.data, "base64").length });
  assert.throws(() => storage.save("one", [video]), { code: "insufficient_storage" });
  assert.equal(f.db.attachmentIds().size, 0);
  assert.deepEqual(readdirSync(f.directory), []);
});

test("both agent protocols receive ordered rasters, timestamps, and the visual-only limitation", () => {
  const claude = buildClaudeUserMessage("Inspect", [image, video]);
  const content = claude.message.content;
  assert.equal(content.filter(block => block.type === "image").length, 3);
  assert(content.filter(block => block.type === "image").every(block => block.source.media_type === "image/png"));
  const text = content.find(block => block.type === "text")!.text;
  assert.match(text, /images 2-3/); assert.match(text, /0.00s, 3.00s/); assert.match(text, /audio and motion between frames are not included/);
  const codex = codexInput("Inspect", [image, video]);
  assert.equal(codex.filter(block => block.type === "image").length, 3);
  assert(!JSON.stringify(codex).includes("data:video/"));
  assert(!JSON.stringify(claude).includes(video.data));
  assert.match(JSON.stringify(codex), /0.00s, 3.00s/);
});


test("MP4 and MOV containers retain their original media type and require a matching MIME claim", t => {
  const f = fixture(t);
  for (const [extension, mediaType] of [["mp4", "video/mp4"], ["mov", "video/quicktime"]]) {
    const data = readFileSync(new URL(`../../../web/tests/fixtures/blue-video.${extension}`, import.meta.url)).toString("base64");
    const input = { ...video, mediaType, data };
    const refs = f.storage.save("one", [input])!;
    assert.deepEqual(f.storage.load("one", refs), [input]);
    assert.throws(() => f.storage.save("two", [{ ...input, mediaType: "video/webm" }]), /Invalid video/);
  }
});

test("general files preserve names, bytes, queue editing, and retention across restart", t => {
  const f = fixture(t);
  const file = { mediaType: "application/octet-stream", data: Buffer.from("<html>not a preview</html>").toString("base64"), file: { name: "report.html" } };
  const empty = { ...file, data: "", file: { name: "empty.txt" } };
  const c = new MessageController(f.db, { assertWritable() {}, canStart() { return false; }, settings() { return {}; },
    changed() {}, start() {}, async steer() { return "delivered"; } }, f.storage, new NodeIdentifierGenerator(), { now: Date.now, every: () => () => {} });
  t.after(() => c.close());
  const request = { clientMessageId: randomUUID(), mode: "queue" as const, text: '확인 "data":null', images: [file, empty], expectedRunId: null };
  const upload = (input: typeof file) => uploadedFile(input.file, Buffer.from(input.data, "base64"), bytes => bytes.toString("base64"));
  const message = c.submit("one", { ...request, images: sanitizeImages(request.images.map(upload)) }).messages[0];
  // A legacy retry after an update must match the multipart receipt exactly.
  assert.deepEqual(c.submit("one", request).messages, [message]);
  assert.throws(() => c.submit("one", { ...request, images: [upload({ ...file, data: "AA==" }), empty] }), /different content/);
  const refs = message.attachments!;
  assert(refs.every(ref => AttachmentSchema.safeParse(ref).success));
  assert.deepEqual(refs.map(ref => ref.file?.name), ["report.html", "empty.txt"]);
  assert(!JSON.stringify(f.db.readMessageState("one")).includes(file.data));
  assert.deepEqual(c.action("one", message.id, { action: "edit", token: randomUUID(), version: 1 }).messages[0].images, [file, empty]);
  assert.throws(() => f.storage.read("two", refs[0].id), { code: "not_found" });
  remember(f.db, "one", refs); f.restart();
  assert.deepEqual(f.storage.load("one", refs), [file, empty]);
  assert.equal(f.storage.save("one", [{ ...file, file: { name: "renamed.html" } }])![0].file?.name, "renamed.html");
  assert.equal(refs[0].file?.name, "report.html");
  const store = new ExecutionStore(join(f.directory, "..", "executions"));
  t.after(() => store.close());
  const record = store.reserve({ taskId: "one", agent: "codex", cwd: f.directory, prompt: "Read",
    images: f.storage.load("one", refs, "execution") }, "/opt/releases/current", process.execPath);
  assert.equal(statSync(join(f.directory, refs[0].id)).nlink, 2, "reservation reuses the stored inode");
  f.db.writeMessageState("one", { revision: 1, runId: null, paused: false, messages: [] });
  f.db.setTaskStatus("one", "archived", false, 1);
  createAttachmentStorage(f.db, { ...policy, retentionMs: 1000 }, () => 10_000).prune();
  assert.throws(() => f.storage.read("one", refs[0].id), { code: "gone" });
  const staged = createInputFiles(f.directory, record.id);
  t.after(staged.cleanup);
  const args = store.get(record.id).args;
  assert.deepEqual(args.images, [file, empty], "retention cannot invalidate an admitted input");
  const { text } = staged.prepare(args.prompt, args.images);
  const path = JSON.parse(text.match(/bytes\): (".*report.html")/)![1]);
  assert.deepEqual(readFileSync(path), Buffer.from(file.data, "base64"));
  writeFileSync(path, "provider edit");
  assert.deepEqual(store.get(record.id).args.images, [file, empty]);
  assert(store.cancelBeforeStart(record.id));
  assert(!existsSync(join(store.directory, record.id + ".files")));
});

test("file validation rejects unsafe names, malformed bytes, mixed metadata and oversized batches atomically", t => {
  const f = fixture(t), file = { mediaType: "application/octet-stream", data: "aGVsbG8=", file: { name: "readme.txt" } };
  for (const invalid of [
    ...["../escape", "a/b", "a\\b", ".", "..", "", "bad\nname", "x".repeat(256), "한".repeat(100)].map(name => ({ ...file, file: { name } })),
    { ...file, data: "%%%" }, { ...file, data: "aGVsbG8" }, { ...file, file: undefined },
    { ...file, mediaType: "text/html" }, { ...file, width: 1, height: 1 }, { ...file, video: video.video },
    { ...file, data: Buffer.alloc(INPUT_FILE_POLICY.maxBytes + 1).toString("base64") },
  ]) assert.throws(() => f.storage.save("one", [image, invalid]), /Invalid file/);
  assert.equal(f.db.attachmentIds().size, 0);
  assert.throws(() => f.storage.save("one", Array(9).fill(file)), /Too many/);
  assert.throws(() => buildClaudeUserMessage("Read", [file]), /must be staged/);
  assert.throws(() => codexInput("Read", [file]), /must be staged/);
});


test("a 256 MiB file and a 64 MiB file fit one request and survive durable storage", t => {
  const f = fixture(t);
  const bytes = [Buffer.alloc(INPUT_FILE_POLICY.maxBytes, 0x61), Buffer.alloc(64 * 1024 * 1024, 0x62)];
  const files = bytes.map((data, index) => ({ mediaType: "application/octet-stream", data: data.toString("base64"), file: { name: `large-${index}.bin` } }));
  assert.equal(bytes[0].length, 256 * 1024 * 1024);
  const wireBytes = files.reduce((sum, file) => sum + file.data.length, 0);
  assert(wireBytes > 384 * 1024 * 1024);
  assert(wireBytes + 100_000 < INPUT_IMAGE_POLICY.maxWireBytes);
  const refs = f.storage.save("one", files)!;
  assert.deepEqual(refs.map(ref => ref.size), bytes.map(data => data.length));
  assert.deepEqual(refs.map(ref => ref.file?.name), files.map(file => file.file.name));
  f.restart();
  for (const [index, ref] of refs.entries()) {
    assert.deepEqual(f.storage.read("one", ref.id).bytes, bytes[index]);
    assert.throws(() => f.storage.read("two", ref.id), { code: "not_found" });
  }
});


test("general files reject noncanonical Base64 while preserving empty and padded binary content", () => {
  const file = (data: string) => [{ mediaType: "application/octet-stream", data, file: { name: "fixture.bin" } }];
  for (const data of ["", "AA==", "AAA=", "AAAA", "/w==", "//8=", "////"]) {
    assert.equal(sanitizeImages(file(data))?.[0].data, data);
  }
  for (const data of ["A", "AA", "AAA", "A===", "====", "AA=A", "AB==", "AAB=", "_w==", "-AAA", "AA==AA=="]) {
    assert.throws(() => sanitizeImages(file(data)), /Invalid file/);
  }
  assert.equal(sanitizeImages(file(" Y Q = = "))?.[0].data, "YQ==", "existing whitespace normalization remains supported");
});
