import { WebSocket } from "ws";
import { once } from "node:events";
import { Hono } from "hono";
import { unixTransport } from "../../src/modules/terminals/adapters/outbound/linux.js";
import { ViewHost } from "../../src/modules/installation/adapters/outbound/view-host.js";
import { controlRequest } from "../../src/modules/tasks/adapters/inbound/session-control.js";
import { readReport } from "../../src/modules/pinky/adapters/outbound/worker-report.js";
import { PinkyJobs } from "../../src/modules/pinky/adapters/outbound/sqlite-jobs.js";
import { startBrain } from "../../src/composition/pinky-brain.js";
import { createPinkyConversations } from "../../src/composition/pinky.js";
import { ResourceScope } from "../../src/kernel/resource-scope.js";
import { TURN_CONTROL_HEADER, TURN_CONTROL_VERSION } from "@palmagent/shared/http";
import { sessionCommand } from "../../src/composition/cli-commands.js";
import { staticFiles } from "../../src/platform/http/static.js";
import type { TaskTranscriptReader } from "../../src/modules/tasks/application/ports/outbound/transcript.js";
import type { TaskActivityReader } from "../../src/modules/tasks/application/ports/outbound/activity.js";
import type { TaskUsageReader } from "../../src/modules/tasks/application/ports/outbound/usage.js";
import { ApplicationError } from "../../src/kernel/errors.js";
import { createTaskService } from "../../src/composition/task-service.js";
import { webauthn } from "../../src/modules/auth/adapters/outbound/webauthn.js";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { acquireRuntimeLock } from "../../src/platform/filesystem/update-lock.js";
import { NativeRetainedTurns } from "../../src/modules/tasks/adapters/outbound/native-retained-turns.js";
import { NativeTaskTranscript } from "../../src/modules/tasks/adapters/outbound/native-task-transcript.js";
import { goAuth } from "../../src/modules/auth/adapters/outbound/go-auth.js";
import { openGoGateway } from "../../src/platform/http/go-gateway.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { sharedCodexServer } from "../support/codex-shared-server.js";
import { createServer, request } from "node:http";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getRequestListener } from "@hono/node-server";
import { AuthService } from "../../src/modules/auth/application/use-cases/auth-service.js";
import { AccountLimitReader } from "../../src/modules/agents/adapters/outbound/account-limits.js";
import { SkillDiscovery } from "../../src/modules/agents/adapters/outbound/skills.js";
import { VoiceSessions } from "../../src/modules/agents/adapters/outbound/voice.js";
import { defaultModelCatalog } from "../../src/modules/agents/adapters/outbound/model-catalog.js";
import { nativeHome } from "../../src/modules/tasks/adapters/outbound/native-session.js";
import { config } from "../../src/composition/config.js";
import { Db } from "../../src/composition/database.js";
import { createAttachmentStorage } from "../../src/composition/attachments.js";
import { taskPreviews } from "../../src/modules/tasks/adapters/outbound/task-previews.js";
import { Hub } from "../../src/platform/events/hub.js";
import type { RunnerBackend } from "../../src/modules/agents/api.js";
import { ExecutionBackend } from "../../src/modules/agents/adapters/outbound/execution-client.js";
import { ExecutionStore } from "../../src/modules/agents/adapters/outbound/execution-store.js";
import { InProcessBackend } from "../../src/modules/agents/adapters/outbound/inproc-backend.js";
import { PushService } from "../../src/modules/tasks/adapters/outbound/web-push.js";
import { RoutineService } from "../../src/modules/routines/application/use-cases/routine-service.js";
import { NodeIdentifierGenerator } from "../../src/platform/process/id-generator.js";
import { LocalRoutineScriptRunner } from "../../src/modules/routines/adapters/outbound/local-script-runner.js";
import { TaskService } from "../../src/modules/tasks/application/use-cases/task-service.js";
import { LocalAccountProfiles } from "../../src/modules/tasks/adapters/outbound/account-profiles.js";
import { LocalNativeSessionAdapter } from "../../src/modules/tasks/adapters/outbound/native-session-adapter.js";
import { LocalRepositoryPaths } from "../../src/modules/spaces/adapters/outbound/repository-paths.js";
import { ProcessSupervisor } from "../../src/modules/agents/adapters/outbound/supervisor.js";
import { WorktreeManager } from "../../src/modules/spaces/adapters/outbound/worktree.js";
import { createApp, MAX_BODY_BYTES, MAX_IMAGE_BODY_BYTES } from "../../src/composition/http-app.js";
import { createSpaceSettings } from "../../src/modules/spaces/composition.js";
import { sessionSocket } from "../../src/modules/tasks/adapters/inbound/session-control.js";
import { startSessionControl } from "../../src/composition/session-control.js";
import type { HttpDependencies } from "../../src/composition/http-dependencies.js";
import type { AgentKind, TaskState, UpdateSettingsState, UpdateSettingsStatus } from "@palmagent/shared";
import { MESSAGE_PROTOCOL_HEADER, MESSAGE_PROTOCOL_VERSION } from "@palmagent/shared/http";

const goPinky = process.env.PALMAGENT_TEST_TASK_API ? { binary: process.env.PALMAGENT_TEST_TASK_API, failed: () => assert.fail("Pinky owner disconnected") } : undefined;

function fixture(t: test.TestContext, authEnabled = true, extra: Partial<Pick<HttpDependencies, "updates" | "build" | "modelCatalog" | "agentInstallations" | "telemetry">> & { withPinky?: boolean; withHistory?: boolean; withJournal?: boolean } = {}, backend: RunnerBackend = new InProcessBackend(), usageReader?: TaskUsageReader, activityReader?: TaskActivityReader, transcriptReader?: TaskTranscriptReader) {
  const dir = mkdtempSync(join(tmpdir(), "palmagent-http-"));
  const db = new Db(join(dir, "state/palmagent.db"));
  const lease = extra.withHistory ? acquireRuntimeLock(join(dir, "state")) : undefined;
  const native = lease ? new NativeRetainedTurns(process.env.PALMAGENT_TEST_TASK_API!, db.path, lease.fd, undefined, dir) : undefined;
  const authStore = native ? goAuth(body => native.requestAuth(body), work => native.transaction(work)) : db.auth;
  if (native) {
    transcriptReader = new NativeTaskTranscript({ taskApiDir: dir });
  }
  if (extra.withJournal) backend = new ExecutionBackend(join(dir, "runs"), dir, process.execPath, 1, () => {}, native!.openJournal);
  const hub = new Hub();
  const push = new PushService(db, join(dir, "vapid.json"), undefined);
  const service = createTaskService(db, hub, new ProcessSupervisor(1), backend, new WorktreeManager(), createAttachmentStorage(db),
    new LocalRepositoryPaths(), new LocalNativeSessionAdapter(db.path), new NodeIdentifierGenerator(),
    push, undefined, undefined, taskPreviews, undefined, undefined, new VoiceSessions(), new SkillDiscovery(), new AccountLimitReader(async agent => agent === "claude" ? { rate_limits_available: false } : { rateLimits: {} }), usageReader, activityReader, transcriptReader, native);
  const settings = { ...config, authEnabled, rpId: "localhost", authOrigin: authEnabled ? "https://localhost" : "", repoRoots: [dir], staticDir: join(dir, "web") };
  const auth = new AuthService(authStore, settings, webauthn);
  const shutdown = new AbortController();
  const repoSettings = createSpaceSettings(join(dir, "state"), settings.repoRoots);
  const modelCatalog = extra.modelCatalog ?? { get: async (agent: AgentKind) => defaultModelCatalog(agent) };
  const resources = new ResourceScope();
  const pinky = extra.withPinky ? createPinkyConversations(dir, service, resources,
    new ProcessSupervisor(1), backend, new WorktreeManager(), push, undefined, undefined, undefined, undefined,
    goPinky) : undefined;
  const app = createApp({ goGateway: extra.withHistory,
    hub, service, pinky, spaceCatalog: db, auth, config: settings, settings: repoSettings, shutdown: shutdown.signal,
    push, routines: new RoutineService(db, service, new NodeIdentifierGenerator(), new LocalRoutineScriptRunner(new WorktreeManager()), hub), ...extra, modelCatalog });
  // Ordinary fixture writes represent browser requests from the configured origin.
  // An explicit empty origin exercises clients which omit the header.
  const request = app.request.bind(app);
  app.request = (input, init, env) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("origin")) headers.set("origin", settings.authOrigin);
    return request(input, { ...init, headers }, env);
  };
  const cleanup: Array<() => Promise<void>> = [];
  t.after(async () => {
    shutdown.abort();
    service.beginShutdown();
    try {
      for (const dispose of cleanup.reverse()) await dispose();
      await resources.close();
      await backend.close?.();
    } finally {
      await native?.close();
      lease?.();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  const closeListener = (server: ReturnType<typeof createServer>) => cleanup.push(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { dir, db, native, authStore, hub, push, service, pinky, auth, settings, repoSettings, shutdown, modelCatalog, app, closeListener, cleanup };
}

test("side chat routes require auth, validate input, and resolve provider identity from the task", async t => {
  const f = fixture(t);
  const task = { taskId: "side-task", repoId: "r", agent: "codex" as const, prompt: "Hello", status: "idle" as const,
    sessionId: "parent-thread", worktreePath: "/workspace", interrupted: false, permission: "read-only",
    createdAt: 1, updatedAt: 1, lastActivityAt: 1 };
  t.mock.method(f.service, "getTask", () => task);
  const snapshot: import("@palmagent/shared").SideChatSnapshot = {
    id: "11111111-1111-4111-8111-111111111111", status: "idle", messages: [], revision: 1, completed: 0,
  };
  const opens: import("../../src/modules/agents/api.js").SideChatTarget[] = [];
  let sends = 0, stops = 0, ends = 0;
  f.service.sideChats = {
    get: () => snapshot,
    open: async target => { opens.push(target); return snapshot; },
    send: async () => { sends++; return snapshot; },
    stop: async () => { stops++; return snapshot; },
    end: () => { ends++; return { ...snapshot, status: "ended" }; },
    close() {},
  };
  const path = "/api/tasks/side-task/side-chat";
  assert.equal((await f.app.request(path)).status, 401);
  assert.equal((await f.app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);
  assert.equal(opens.length, 0);
  f.db.createSession("side-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=side-session`, "content-type": "application/json" };
  const opened = await f.app.request(path, { method: "POST", headers, body: "{}" });
  assert.equal(opened.status, 200); assert.equal(opens[0].sessionId, task.sessionId);
  assert.equal(opens[0].cwd, task.worktreePath); assert.equal(opens[0].taskId, task.taskId);
  const read = await f.app.request(path, { headers });
  assert.equal(read.headers.get("cache-control"), "no-store");
  assert.equal((await read.json()).sideChat.id, snapshot.id);
  const message = { sessionId: snapshot.id, messageId: "22222222-2222-4222-8222-222222222222", text: "Why?" };
  for (const bad of [{ ...message, text: "" }, { ...message, cwd: "/other" }, { ...message, sessionId: "invalid" }]) {
    assert.equal((await f.app.request(path + "/messages", { method: "POST", headers, body: JSON.stringify(bad) })).status, 400);
  }
  assert.equal(sends, 0);
  assert.equal((await f.app.request(path + "/messages", { method: "POST", headers, body: JSON.stringify(message) })).status, 200);
  assert.equal(sends, 1);
  assert.equal((await f.app.request(path + "/stop", { method: "POST", headers, body: JSON.stringify({ sessionId: snapshot.id }) })).status, 200);
  assert.equal(stops, 1);
  assert.equal((await f.app.request(path, { method: "DELETE", headers, body: JSON.stringify({ sessionId: snapshot.id }) })).status, 200);
  assert.equal(ends, 1);
  Object.assign(task, { status: "archived" });
  assert.equal((await f.app.request(path, { method: "POST", headers, body: "{}" })).status, 409);
  Object.assign(task, { status: "idle", agent: "claude" });
  assert.equal((await f.app.request(path, { method: "POST", headers, body: "{}" })).status, 400);
});

test("compatible message submissions cross build versions without opening other writes or bypassing auth", async t => {
  const f = fixture(t, true, { build: { version: "new-build", sourceCommit: "fixture", dirty: false } });
  const task = { taskId: "t", repoId: "r", agent: "codex" as const, prompt: "Hello", status: "idle" as const,
    interrupted: false, permission: "read-only", createdAt: 1, updatedAt: 1, lastActivityAt: 1 };
  const created = t.mock.method(f.service, "createTask", () => task);
  const submitted = t.mock.method(f.service, "submitMessage", () => ({ revision: 1, paused: false, runId: null, messages: [] }));
  t.mock.method(f.service, "resolveMessageSkills", async () => undefined);
  f.db.createSession("message-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=message-session`, "content-type": "application/json",
    "x-palmagent-version": "old-build", [MESSAGE_PROTOCOL_HEADER]: MESSAGE_PROTOCOL_VERSION };
  const first = { repoId: "r", agent: "codex", prompt: "Hello", clientRequestId: "11111111-1111-4111-8111-111111111111" };
  const message = { text: "Hello", mode: "send", expectedRunId: null, clientMessageId: first.clientRequestId };
  for (const [path, body, success] of [["/api/tasks", first, 201], ["/api/tasks/t/messages", message, 202]] as const) {
    const request = (extra = {}) => f.app.request(path, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    const accepted = await request();
    assert.equal(accepted.status, success);
    assert.equal(accepted.headers.get("x-palmagent-version"), "new-build");
    for (const protocol of ["", "future-protocol"]) {
      const refused = await request({ [MESSAGE_PROTOCOL_HEADER]: protocol });
      assert.equal(refused.status, 409);
      assert.equal((await refused.json()).code, "update-required");
    }
    assert.equal((await request({ cookie: "" })).status, 401);
    assert.equal((await request({ origin: "https://other.example" })).status, 403);
  }
  assert.equal(created.mock.callCount(), 1);
  assert.equal(submitted.mock.callCount(), 1);
  for (const path of ["/api/tasks/t/stop", "/api/tasks/t/messages/m", "/api/settings/updates"]) {
    assert.equal((await f.app.request(path, { method: "POST", headers, body: "{}" })).status, 409, path);
  }
  const stop = t.mock.method(f.service, "stop", () => task);
  const pinned = (body: object) => f.app.request("/api/tasks/t/stop", {
    method: "POST", headers: { ...headers, [TURN_CONTROL_HEADER]: TURN_CONTROL_VERSION }, body: JSON.stringify(body),
  });
  assert.equal((await pinned({})).status, 400);
  assert.equal((await pinned({ expectedRunId: "observed-turn" })).status, 200);
  assert.deepEqual(stop.mock.calls[0]?.arguments, ["t", "observed-turn"]);
  f.shutdown.abort();
  const restarting = await f.app.request("/api/tasks", { method: "POST", headers, body: JSON.stringify(first) });
  assert.equal(restarting.status, 503);
  assert.equal((await restarting.json()).code, "update_in_progress");
});

test("maintenance identifies retryable task admission without accepting a new message", t => {
  const f = fixture(t);
  Object.defineProperty(f.service, "updating", { get: () => true });
  assert.throws(() => f.service.createTask({ repoId: "r", agent: "codex", prompt: "Wait" }), { code: "update_in_progress" });
  assert.throws(() => f.service.submitMessage("t", {
    clientMessageId: "11111111-1111-4111-8111-111111111111", mode: "queue", text: "Wait", expectedRunId: null,
  }), { code: "update_in_progress" });
  assert.equal(f.db.readMessageState("t"), undefined);
});

test("voice routes require authentication and resolve Codex profiles without switching task accounts", async t => {
  const f = fixture(t);
  const repo = await f.service.createRepo({ path: f.dir });
  const id = "11111111-1111-4111-8111-111111111111";
  const calls: string[] = [];
  f.service.voice!.start = async (home, sdp) => { calls.push(home); assert.equal(sdp, "v=0\r\noffer"); return { id, sdp: "v=0\r\nanswer" }; };
  const now = Date.now(); f.db.createSession("voice-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=voice-session`, "content-type": "application/json" };
  const start = (context: object, authenticated = true) => f.app.request("/api/voice", {
    method: "POST", headers: authenticated ? headers : undefined, body: JSON.stringify({ context, sdp: "v=0\r\noffer" }),
  });
  const draft = { repoId: repo.id, agent: "claude", accountId: "local-claude" };
  assert.equal((await start(draft, false)).status, 401);
  const result = await start(draft);
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { id, sdp: "v=0\r\nanswer" });

  const profiles = new LocalAccountProfiles(f.dir);
  f.service.accountProfiles = profiles;
  const home = join(f.dir, "voice-profile");
  mkdirSync(home);
  profiles.change({ action: "add", agent: "codex", name: "Voice", directory: home });
  const voiceAccountId = profiles.list().accounts.find(a => a.name === "Voice")!.id;
  assert.equal((await start(draft)).status, 400);
  assert.equal((await start({ ...draft, voiceAccountId: "local-claude" })).status, 400);
  profiles.change({ action: "default", agent: "codex", repoId: repo.id, id: voiceAccountId });
  for (const agent of ["claude", "codex"] as const) {
    f.db.insertTask({ taskId: agent, repoId: repo.id, agent, prompt: "fixture", permission: "read-only",
      status: "idle", worktreePath: f.dir, interrupted: false, createdAt: now, updatedAt: now, lastActivityAt: now,
      sessionControl: { owner: "palmagent", home: join(f.dir, agent), transcript: "", cursor: 0, prefixHash: "" } });
  }
  await f.service.init();
  assert.equal((await start({ taskId: "claude" })).status, 200);
  assert.equal((await start({ taskId: "codex", voiceAccountId })).status, 200);
  assert.equal((await start({ taskId: "codex" })).status, 200);
  assert.equal((await start({ ...draft, agent: "codex", accountId: "local-codex" })).status, 200);
  profiles.change({ action: "edit", id: voiceAccountId, name: "Voice", enabled: false });
  assert.equal((await start({ taskId: "codex", voiceAccountId })).status, 400);
  assert.equal((await start({ taskId: "claude" })).status, 400);
  assert.deepEqual(calls, [nativeHome("codex"), home, home, join(f.dir, "codex"), nativeHome("codex")]);
  assert.equal(f.service.getTask("claude").sessionControl?.home, join(f.dir, "claude"));
  assert.equal((await f.app.request(`/api/voice/${id}/heartbeat`, { method: "POST", headers })).status, 410);
  assert.equal((await f.app.request(`/api/voice/${id}`, { method: "DELETE", headers })).status, 200);
  assert.equal((await f.app.request("/api/voice/not-an-id", { method: "DELETE", headers })).status, 400);
});

test("runtime model catalog is authenticated, scoped to the selected provider home, and not browser-cacheable", async t => {
  const calls: string[] = [];
  const f = fixture(t, true, { modelCatalog: { get: async (agent, home) => { calls.push(home); return defaultModelCatalog(agent); } } });
  const now = Date.now();
  f.db.createSession("catalog-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=catalog-session` };
  assert.equal((await f.app.request("/api/model-catalog")).status, 401);
  const response = await f.app.request("/api/model-catalog", { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), defaultModelCatalog("codex"));
  const home = join(f.dir, "pinned-profile");
  f.db.insertRepo({ id: "r", name: "repo", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: now });
  f.db.insertTask({ taskId: "pinned", repoId: "r", agent: "claude", prompt: "fixture", permission: "plan",
    status: "idle", interrupted: false, createdAt: now, updatedAt: now, lastActivityAt: now,
    sessionControl: { owner: "palmagent", home, transcript: "", cursor: 0, prefixHash: "" } });
  await f.service.init();
  for (const query of ["agent=claude", "taskId=pinned"]) {
    const response = await f.app.request(`/api/model-catalog?${query}`, { headers });
    assert.deepEqual(await response.json(), defaultModelCatalog("claude"));
  }
  assert.deepEqual(calls, [nativeHome("codex"), nativeHome("claude"), home]);
});

// Use the real Node adapter: cookies, streamed bodies and HEAD can differ from
// app.request even when route-level unit tests pass.
test("HTTP auth gates and input failures preserve cookies, status codes and mutation boundaries", async (t) => {
  const f = fixture(t);
  const server = createServer(getRequestListener(f.app.fetch));
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  f.closeListener(server);
  const address = server.address(); assert.ok(address && typeof address === "object");
  const base = `http://localhost:${address.port}`;
  const now = Date.now();
  f.db.createSession("fixture-session", now, now + 60_000);
  f.db.createSession("expired-session", now - 1000, now - 1);
  const headers = { origin: f.settings.authOrigin, cookie: `${f.settings.cookieName}=fixture-session`, "content-type": "application/json" };
  assert.equal((await fetch(base + "/api/health")).status, 200);
  for (const path of ["/api/auth/devices", "/api/tasks", "/api/tasks/t/history?before=2", "/api/tasks/t/history?format=transcript", "/api/tasks/t/history/items?key=1", "/api/tasks/t/history/content?key=1", "/api/tasks/fixture/account-limits", "/api/compatibility", "/api/terminals", "/api/stream", "/api/agents/stream", "/api/unknown"]) {
    const denied = await fetch(base + path);
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get("cache-control"), "no-store");
  }
  const devices = await fetch(base + "/api/auth/devices", { headers });
  const body = await devices.text();
  assert.equal(devices.status, 200);
  assert.doesNotMatch(body, /fixture-session|expired-session/);
  assert.equal(JSON.parse(body).devices.length, 1);
  assert.equal((await fetch(base + "/api/auth/enroll-token", { method: "POST" })).status, 403);
  for (const cookie of [`${f.settings.cookieName}=expired-session`, `${f.settings.cookieName}=%ZZ`]) {
    assert.equal((await fetch(base + "/api/tasks", { headers: { cookie } })).status, 401);
  }
  const list = await fetch(base + "/api/tasks", { headers });
  assert.equal(list.status, 200);
  assert.equal(list.headers.get("cache-control"), "no-store");
  assert.equal((await fetch(base + "/api/tasks/missing/account-limits", { headers })).status, 404);
  assert.equal((await fetch(base + "/api/tasks/", { headers })).status, 404);
  assert.equal((await fetch(base + "/api/stream", { method: "HEAD", headers })).status, 404);
  assert.equal((await fetch(base + "/api/tasks/%ZZ", { headers })).status, 400);
  assert.equal((await fetch(base + "/api/tasks?status=invalid", { headers })).status, 400);
  assert.equal((await fetch(base + "/api/repos", { method: "POST", headers: { ...headers, origin: "https://other.example" }, body: "{}" })).status, 403);
  for (const body of ["{", "null", "[]", '{"path":12}', '{"path":"/fixture","name":false}']) {
    assert.equal((await fetch(base + "/api/repos", { method: "POST", headers, body })).status, 400);
  }
  assert.equal(f.service.listRepos().length, 0);
  const tooLarge = await f.app.request("/api/repos", { method: "POST", headers: { ...headers, "content-length": String(MAX_BODY_BYTES + 1) }, body: "{}" });
  assert.equal(tooLarge.status, 413);
  const sendChunked = (path: string, body: string, method = "POST") => new Promise<number>((resolve, reject) => {
    const req = request(base + path, { method, headers: { ...headers, "transfer-encoding": "chunked" } }, (res) => {
      res.resume(); res.once("end", () => resolve(res.statusCode!));
    });
    req.on("error", reject); req.end(body);
  });
  const oversized = JSON.stringify({ text: "한".repeat(Math.ceil(MAX_BODY_BYTES / 3)) });
  for (const [path, method] of [["/api/auth/login/verify", "POST"], ["/api/settings/updates", "PATCH"], ["/api/tasks/t", "PATCH"]]) {
    assert.equal(await sendChunked(path, oversized, method), 413, path);
  }
  for (const path of ["/api/tasks", "/api/tasks/t/messages", "/api/tasks/t/messages/m", "/api/tasks/t/followup", "/api/tasks/t/steer"]) {
    // Larger attachment envelopes reach validation; an invalid body cannot mutate state.
    assert.equal(await sendChunked(path, "{}".padEnd(MAX_BODY_BYTES + 1)), 400, path);
    assert.equal((await f.app.request(path, { method: "POST", headers: { ...headers, "content-length": String(MAX_IMAGE_BODY_BYTES) }, body: "{}" })).status, 400, path);
    assert.equal((await f.app.request(path, { method: "POST", headers: { ...headers, "content-length": String(MAX_IMAGE_BODY_BYTES + 1) }, body: "{}" })).status, 413, path);
  }
  assert.equal(await sendChunked("/api/auth/login/options", "{}".padEnd(MAX_BODY_BYTES)), 200);
  assert.equal(await sendChunked("/api/auth/login/options", "{}".padEnd(MAX_BODY_BYTES + 1)), 413);
  assert.equal(await sendChunked("/api/tasks/t/stop", oversized), 413);
  assert.equal(f.service.listTasks().length, 0);
  const options = await fetch(base + "/api/auth/login/options", { method: "POST", headers: { origin: f.settings.authOrigin } });
  assert.equal(options.status, 200);
  assert.equal(options.headers.get("cache-control"), "no-store");
  assert.match(options.headers.get("set-cookie")!, /wa_chal=.*HttpOnly.*Secure.*SameSite=Lax/i);
  const logout = await fetch(base + "/api/auth/logout", { method: "POST", headers });
  assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/i);
  assert.equal((await fetch(base + "/api/tasks", { headers })).status, 401);
});

test("update settings require authentication, validate one bounded preference, and report the running build", async (t) => {
  let changes = 0;
  const state: UpdateSettingsState = { availability: "available", settings: {
    channel: "stable", autoUpdate: false, discovery: null, pending: null, lastUpdate: null,
  } };
  const updates = {
    async status() { return state; },
    async action() { changes++; return state; },
    async resume() { return state; },
    async change(change: import("@palmagent/shared").UpdateSettingsChange) {
      changes++;
      Object.assign(state.settings!, change);
      return state;
    },
  };
  const f = fixture(t, true, { updates, build: { version: "0.1.0-alpha.4", sourceCommit: "fixture", dirty: false } });
  const path = "/api/settings/updates";
  const now = Date.now();
  f.db.createSession("settings-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=settings-session`, "content-type": "application/json" };
  assert.equal((await f.app.request(path)).status, 401);
  assert.equal((await f.app.request(path, { method: "PATCH", body: '{"autoUpdate":true}' })).status, 401);
  const initial = await f.app.request(path, { headers });
  assert.equal(initial.headers.get("cache-control"), "no-store");
  assert.deepEqual(await initial.json(), { ...state, currentVersion: "0.1.0-alpha.4" });
  for (const input of ["{", "null", "[]", "{}", '{"autoUpdate":"true"}', '{"channel":"next"}',
    '{"autoUpdate":true,"channel":"preview"}', '{"autoUpdate":true,"command":"install"}', '{"dataDir":"/other"}']) {
    assert.equal((await f.app.request(path, { method: "PATCH", headers, body: input })).status, 400, input);
  }
  assert.equal((await f.app.request(path, { method: "PATCH", headers: { ...headers, origin: "https://other.example" }, body: '{"autoUpdate":true}' })).status, 403);
  assert.equal(changes, 0);
  for (const change of [{ channel: "preview" }, { autoUpdate: true }]) {
    const result = await f.app.request(path, { method: "PATCH", headers, body: JSON.stringify(change) });
    assert.equal(result.status, 200);
    assert.equal((await result.json() as UpdateSettingsStatus).currentVersion, "0.1.0-alpha.4");
  }
  assert.equal(changes, 2);
  assert.equal(state.settings?.channel, "preview");
  assert.equal(state.settings?.autoUpdate, true);
  const dev = fixture(t, false, { updates });
  for (const method of ["PATCH", "POST"]) {
    assert.equal((await dev.app.request(path, { method, body: "{" })).status, 403, "admission precedes body parsing");
  }
  assert.equal((await (await dev.app.request(path)).json() as UpdateSettingsStatus).availability, "authentication-required");
  assert.equal((await dev.app.request(path, { method: "PATCH", body: '{"autoUpdate":false}' })).status, 403);
  assert.equal(changes, 2);
  assert.equal((await f.app.request(path, { method: "POST", body: '{"action":"visit"}' })).status, 401);
  assert.equal((await dev.app.request(path, { method: "POST", body: '{"action":"visit"}' })).status, 403);
  for (const input of [{ action: "resume" }, { action: "install" }, { action: "install", version: "1.0.0", command: "sh" }, { action: "visit", path: "/other" }]) {
    assert.equal((await f.app.request(path, { method: "POST", headers, body: JSON.stringify(input) })).status, 400);
  }
  assert.equal((await f.app.request(path, { method: "POST", headers: { ...headers, origin: "https://other.example" }, body: '{"action":"visit"}' })).status, 403);
  const old = await f.app.request(path, { method: "POST", headers: { ...headers, "x-palmagent-version": "0.1.0-alpha.3" }, body: '{"action":"visit"}' });
  assert.equal(old.status, 409);
  const oldError = await old.json();
  assert.ok(oldError && typeof oldError === "object" && "code" in oldError);
  assert.equal(oldError.code, "update-required");
  assert.equal(old.headers.get("x-palmagent-version"), "0.1.0-alpha.4");
  assert.equal(changes, 2, "old screens cannot change the new server");
  for (const input of [{ action: "visit" }, { action: "check" }, { action: "install", version: "0.1.0-alpha.5" }]) {
    assert.equal((await f.app.request(path, { method: "POST", headers: { ...headers, "x-palmagent-version": "0.1.0-alpha.4" }, body: JSON.stringify(input) })).status, 200);
  }
  assert.equal(changes, 5);
});

test("Space settings authenticate writes and share live discovery, browse, and reset with the CLI store", async (t) => {
  const f = fixture(t);
  const path = "/api/settings/repos";
  const now = Date.now();
  f.db.createSession("repo-settings-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=repo-settings-session`, "content-type": "application/json" };
  const get = async (url: string) => {
    const response = await f.app.request(url, { headers });
    assert.equal(response.status, 200);
    return response.json() as Promise<any>;
  };
  const patch = (body: unknown) => f.app.request(path, { method: "PATCH", headers, body: JSON.stringify(body) });
  assert.equal((await f.app.request(path)).status, 401);
  assert.equal((await f.app.request(path, { method: "PATCH", body: '{"action":"reset"}' })).status, 401);
  assert.equal((await f.app.request(path, { headers })).headers.get("cache-control"), "no-store");
  assert.equal((await f.app.request(path, { method: "PATCH", headers: { ...headers, origin: "https://other.example" }, body: '{"action":"reset"}' })).status, 403);
  for (const body of [{}, { action: "reset", extra: true }, { action: "set", paths: "bad" },
    { action: "set", paths: ["relative"] }, { action: "set", paths: [join(f.dir, "missing")] }]) {
    assert.equal((await patch(body)).status, 400);
  }
  const root = join(f.dir, "search");
  const repo = join(root, "project");
  mkdirSync(join(repo, ".git"), { recursive: true });
  f.db.insertRepo({ id: "registered", name: "existing", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: now });
  assert.equal((await patch({ action: "set", paths: [root] })).status, 200);
  const cliStore = createSpaceSettings(f.repoSettings.dataDir, f.settings.repoRoots);
  assert.deepEqual(cliStore.get().repoRoots, [root]);
  assert.deepEqual((await get("/api/repos/discover")).repos.map((r: { path: string }) => r.path), [repo]);
  assert.equal((await get("/api/fs/list")).path, root);
  cliStore.change({ action: "set", paths: [] });
  assert.deepEqual((await get(path)).repoRoots, []);
  assert.deepEqual((await get("/api/repos/discover")).repos, []);
  assert.equal((await get("/api/repos")).repos.length, 1, "registered spaces remain");
  assert.equal((await patch({ action: "reset" })).status, 200);
  assert.deepEqual(cliStore.get().repoRoots, [f.dir]);
  assert.equal((await get("/api/fs/list")).path, f.dir);
  const dev = fixture(t, false);
  assert.equal((await (await dev.app.request(path)).json() as { writable: boolean }).writable, false);
  assert.equal((await dev.app.request(path, { method: "PATCH", body: '{"action":"reset"}' })).status, 403);
});

test("account limits use the task's provider home without starting a turn and are not browser-cacheable", async (t) => {
  const f = fixture(t, false);
  const home = join(f.dir, "selected-account");
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const agent of ["claude", "codex"] as const) f.db.insertTask({ taskId: agent, repoId: "r", agent, prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    ...(agent === "codex" ? { sessionControl: { owner: "palmagent" as const, home, transcript: join(home, "session.jsonl"), cursor: 0, prefixHash: "fixture" } } : {}),
  });
  await f.service.init();
  const calls: unknown[] = [];
  t.mock.method(AccountLimitReader.prototype, "get", async (agent: "claude" | "codex", providerHome: string) => {
    calls.push([agent, providerHome]);
    return agent === "claude" ? { agent, state: "unavailable", checkedAt: 1, modelLimits: [] } : { agent, state: "ready", checkedAt: 1, buckets: [] };
  });
  for (const agent of ["claude", "codex"] as const) {
    const response = await f.app.request(`/api/tasks/${agent}/account-limits`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json() as { agent: string }).agent, agent);
    assert.equal(f.service.getTask(agent).status, "idle");
  }
  assert.deepEqual(calls, [["claude", nativeHome("claude")], ["codex", home]]);
});

test("SSE sends only post-subscription live events and releases slow or disconnected clients", async (t) => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  for (let i = 0; i < 5001; i++) f.db.insertEvent("t", "assistant_text", { text: String(i) }, i + 1);
  await f.service.init();
  let subscribers = 0;
  const subscribe = f.hub.onEvent.bind(f.hub);
  f.hub.onEvent = (callback) => { subscribers++; const off = subscribe(callback); return () => { subscribers--; off(); }; };
  for (const scoped of [false, true]) {
    const response = await f.app.request(`/api/stream${scoped ? "?task=t" : ""}`, { headers: { "Last-Event-ID": "1" } });
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    assert.equal(response.headers.get("cache-control"), "no-cache, no-transform");
    const reader = response.body!.getReader();
    let buffer = new TextDecoder().decode((await reader.read()).value);
    assert.match(buffer, /"type":"tasks"/);
    const snapshot = JSON.parse(buffer.split("data: ")[1].split("\n")[0]);
    assert.equal(snapshot.historyThrough, scoped ? f.db.eventCursor("t") : undefined);
    assert.doesNotMatch(buffer, /id: \d+\ndata: .*"type":"event"/);
    const row = f.db.insertEvent("t", "assistant_text", { text: "live" }, Date.now());
    f.hub.emitEvent(f.db.eventsAfterGlobal(row.id - 1, 1)[0]);
    const target = scoped ? row.seq : row.id;
    const ids: number[] = [];
    while (ids.at(-1) !== target) {
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const match = /^id: (\d+)$/m.exec(frame);
        if (match) ids.push(Number(match[1]));
      }
      if (ids.at(-1) === target) break;
      const next = await reader.read(); assert.equal(next.done, false);
      buffer += new TextDecoder().decode(next.value);
    }
    assert.deepEqual(ids, [target]);
    await reader.cancel();
    assert.equal(subscribers, 0);
  }
  const slow = await f.app.request("/api/stream");
  for (let i = 0; i < 1030; i++) f.hub.emitTasks([]);
  assert.equal(subscribers, 0, "overflow disconnects instead of retaining unbounded output");
  await slow.body!.cancel();
  const remaining = await f.app.request("/api/stream");
  f.shutdown.abort();
  assert.equal(subscribers, 0, "shutdown releases subscriptions");
  await remaining.body!.cancel();
});

test("task SSE snapshots stay scoped and reuse published task lists", async t => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["selected", "other"]) f.db.insertTask({ taskId, repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const listTasks = f.service.listTasks.bind(f.service);
  let lists = 0;
  f.service.listTasks = () => { lists++; return listTasks(); };
  f.service.observeAccountLimits = () => () => {};
  const inbox = (await f.app.request("/api/stream?snapshots=1")).body!.getReader();
  const deltas = (await f.app.request("/api/stream?snapshots=1&taskChanges=1")).body!.getReader();
  const scoped = (await f.app.request("/api/stream?task=selected")).body!.getReader();
  const frame = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
    const text = new TextDecoder().decode((await reader.read()).value);
    return JSON.parse(text.split("data: ")[1].split("\n")[0]);
  };
  assert.deepEqual((await frame(inbox)).tasks.map((task: { taskId: string }) => task.taskId), ["selected", "other"]);
  assert.equal((await frame(deltas)).tasks.length, 2);
  const initial = await frame(scoped);
  assert.deepEqual(initial.tasks.map((task: { taskId: string }) => task.taskId), ["selected"]);
  assert.equal(initial.historyThrough, 0);
  assert.equal((await frame(scoped)).taskLimits, "selected");
  assert.equal(lists, 2, "only the initial inbox connections need a list");

  f.service.rename("other", "Other changed");
  const changed = await frame(deltas);
  assert.equal(changed.type, "task-changes");
  assert.deepEqual(changed.tasks.map((task: { taskId: string }) => task.taskId), ["other"]);
  assert.equal((await frame(inbox)).tasks[1].title, "Other changed");
  // An event acts as a fence: no unrelated snapshot may precede it.
  f.hub.emitEvent({ id: 1, seq: 1, event: { taskId: "selected", agent: "codex", kind: "assistant_text", payload: { text: "live" }, ts: 1 } });
  assert.equal((await frame(scoped)).type, "event");
  f.service.rename("selected", "Selected changed");
  assert.equal((await frame(deltas)).tasks[0].title, "Selected changed");
  assert.equal((await frame(inbox)).tasks[0].title, "Selected changed");
  const update = await frame(scoped);
  assert.equal(update.tasks.length, 1);
  assert.equal(update.tasks[0].title, "Selected changed");
  f.hub.emitTaskChanges([], ["selected"]);
  assert.deepEqual((await frame(deltas)).removed, ["selected"]);
  assert.equal((await frame(inbox)).tasks.length, 1);
  assert.equal((await frame(scoped)).taskLimits, "selected");
  assert.deepEqual((await frame(scoped)).tasks, []);
  assert.equal(lists, 2, "live changes do not rebuild the list for any subscriber");
  await inbox.cancel(); await scoped.cancel(); await deltas.cancel();
});

test("PWA serving preserves shell and asset caching and rejects paths outside the static root", async (t) => {
  const f = fixture(t, false);
  mkdirSync(join(f.dir, "web/assets"), { recursive: true });
  writeFileSync(join(f.dir, "web/index.html"), "<html>fixture</html>");
  writeFileSync(join(f.dir, "web/sw.js"), "// fixture");
  writeFileSync(join(f.dir, "web/assets/app-hash.js"), "// asset");
  const retained = join(f.dir, "previous");
  mkdirSync(join(retained, "assets"), { recursive: true });
  writeFileSync(join(retained, "assets/old-hash.js"), "// previous asset");
  writeFileSync(join(retained, "sw.js"), "// previous worker");
  writeFileSync(join(f.dir, "private.txt"), "private fixture");
  symlinkSync(join(f.dir, "private.txt"), join(f.dir, "web/outside.txt"));
  const app = createApp({ hub: f.hub, spaceCatalog: f.db, service: f.service, auth: f.auth, config: f.settings, settings: f.repoSettings,
    push: new PushService(f.db, join(f.dir, "vapid.json"), undefined), routines: new RoutineService(f.db, f.service, new NodeIdentifierGenerator(), new LocalRoutineScriptRunner(new WorktreeManager()), f.hub), modelCatalog: f.modelCatalog },
    staticFiles(join(f.dir, "web"), retained));
  const oldChunk = await app.request("/assets/old-hash.js");
  assert.equal(await oldChunk.text(), "// previous asset");
  assert.equal(oldChunk.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(await (await app.request("/sw.js")).text(), "// fixture");
  for (const path of ["/", "/sw.js", "/deep/link", "/assets/missing.js"]) {
    const response = await app.request(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-cache");
  }
  assert.equal((await app.request("/assets/app-hash.js")).headers.get("cache-control"), "public, max-age=31536000, immutable");
  for (const path of ["/outside.txt", "/%2e%2e%2fprivate.txt", "/api/unknown"]) assert.equal((await app.request(path)).status, 404);
});

test("private dispatch bounds chunked UTF-8 bytes and rejects malformed input before the service", async (t) => {
  const f = fixture(t, false);
  const server = await startSessionControl(join(f.dir, "state"), f.service);
  f.closeListener(server);
  const send = (path: string, body: string) => new Promise<number>((resolve, reject) => {
    const req = request({ socketPath: sessionSocket(join(f.dir, "state")), method: "POST", path, headers: { "transfer-encoding": "chunked" } }, (res) => {
      res.resume(); res.once("end", () => resolve(res.statusCode!));
    });
    req.on("error", reject); req.end(body);
  });
  assert.equal(await send("/dispatch", "{"), 400);
  assert.equal(await send("/dispatch", "[]"), 400);
  assert.equal(await send("/dispatch", '{"waitPid":"1"}'), 400);
  assert.equal(await send("/dispatch", JSON.stringify({ text: "한".repeat(6000) })), 413);
  assert.equal(await send("/api/tasks", "{}"), 404);
  assert.equal(f.service.listTasks().length, 0);
  assert.equal((await f.app.request("/dispatch", { method: "POST" })).status, 404);
});

test("session rename persists and broadcasts display metadata without changing execution or activity", async (t) => {
  const f = fixture(t);
  f.db.insertRepo({ id: "rename-repo", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "rename-task", repoId: "rename-repo", agent: "codex", title: "Original", prompt: "Keep the prompt", permission: "read-only", status: "idle", interrupted: false, sessionId: "native-session", createdAt: 1, updatedAt: 2, lastActivityAt: 3 });
  await f.service.init();
  const now = Date.now();
  f.db.createSession("rename-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=rename-session`, "content-type": "application/json" };
  const path = "/api/tasks/rename-task";
  const rename = (input: unknown, requestHeaders = headers) => f.app.request(path, { method: "PATCH", headers: requestHeaders, body: JSON.stringify(input) });
  assert.equal((await rename({ title: "Unauthorized" }, { ...headers, cookie: "" })).status, 401);
  assert.equal((await rename({ title: "Cross origin" }, { ...headers, origin: "https://other.example" } as typeof headers)).status, 403);
  for (const input of [{}, { title: null }, { title: 4 }, { title: "" }, { title: "   " }, { title: "x".repeat(201) }, { title: "two\nlines" }]) {
    assert.equal((await rename(input)).status, 400);
  }
  assert.equal(f.db.getTask("rename-task")!.title, "Original");
  assert.equal((await f.app.request("/api/tasks/missing", { method: "PATCH", headers, body: '{"title":"Valid"}' })).status, 404);

  const readers = await Promise.all(["/api/stream", "/api/stream?task=rename-task"].map(async (url) => {
    const response = await f.app.request(url, { headers });
    const reader = response.body!.getReader();
    t.after(() => reader.cancel());
    return reader;
  }));
  async function snapshot(reader: ReadableStreamDefaultReader<Uint8Array>) {
    let buffer = "";
    while (true) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      buffer += new TextDecoder().decode(chunk.value);
      for (const line of buffer.split("\n")) {
        if (line.startsWith("data: ")) {
          const frame = JSON.parse(line.slice(6));
          if (frame.type === "tasks") return frame.tasks;
        }
      }
    }
  }
  for (const reader of readers) await snapshot(reader);
  let broadcasts = 0;
  f.hub.onTasks(() => broadcasts++);
  for (const status of ["running", "awaiting_input", "idle", "archived"] as const) {
    const task = f.service.getTask("rename-task");
    task.status = status;
    f.db.setTaskStatus(task.taskId, status, false, task.updatedAt);
    if (status === "idle") {
      task.sessionControl = { owner: "local", home: f.dir, transcript: join(f.dir, "session.jsonl"), cursor: 0, prefixHash: "fixture" };
      f.db.setSessionControl(task.taskId, task.sessionControl);
    }
    const before = structuredClone(task);
    const result = await rename({ title: `  Renamed ${status} 한글  `, prompt: "must not change", status: "cancelled" });
    assert.equal(result.status, 200);
    const expected = { ...before, title: `Renamed ${status} 한글`, updatedAt: task.updatedAt };
    assert.deepEqual((await result.json() as { task: unknown }).task, JSON.parse(JSON.stringify(expected)));
    assert.deepEqual(f.db.getTask(task.taskId), expected);
    for (const reader of readers) assert.equal((await snapshot(reader))[0].title, expected.title);
  }
  assert.equal(broadcasts, 4);
  assert.equal(f.db.eventCursor("rename-task"), 0, "rename must not create a conversation event");
  const updatedAt = f.service.getTask("rename-task").updatedAt;
  await rename({ title: "Renamed archived 한글" });
  assert.equal(broadcasts, 4, "identical rename should be a no-op");
  assert.equal(f.service.getTask("rename-task").updatedAt, updatedAt);
  const reopened = new Db(join(f.dir, "state/palmagent.db"));
  try { assert.equal(reopened.getTask("rename-task")!.title, "Renamed archived 한글"); }
  finally { reopened.close(); }
});

test("REST history pages and bounded catch-up keep persisted events out of SSE", async (t) => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  f.db.insertEvent("t", "result", { usage: { input_tokens: 1234 } }, 1);
  for (let i = 2; i <= 1000; i++) f.db.insertEvent("t", "tool_result", { text: `row ${i}` }, i);
  await f.service.init();
  const latest = await f.app.request("/api/tasks/t/history");
  assert.equal(latest.status, 200);
  assert.equal(latest.headers.get("cache-control"), "no-store");
  const latestPage = await latest.json() as import("@palmagent/shared").TaskHistoryResponse;
  assert.equal(latestPage.cursor, 1000);
  assert.equal(latestPage.events.length, 200);
  assert.equal(latestPage.events[0].seq, 801);
  assert.equal(latestPage.before, 801);

  const summary = await f.app.request("/api/tasks/t/history/changes?after=500&through=501&details=summary");
  assert.equal(summary.headers.get("cache-control"), "no-store");
  const summaryPage = await summary.json() as import("@palmagent/shared").TaskHistoryChangesResponse;
  assert.equal(summaryPage.after, 500);
  assert.equal(summaryPage.through, 501);
  assert.equal(summaryPage.nextAfter, null);
  assert.equal(summaryPage.events[0].seq, 501);
  assert.equal(summaryPage.events[0].detailsDeferred, true);
  assert.deepEqual(summaryPage.events[0].event.payload, {});

  const full = await f.app.request("/api/tasks/t/history/changes?after=500&through=501");
  assert.deepEqual((await full.json() as import("@palmagent/shared").TaskHistoryChangesResponse).events[0].event.payload,
    { text: "row 501" });

  const catchup: number[] = [];
  let after = 500;
  while (after < 1000) {
    const pageResponse = await f.app.request(`/api/tasks/t/history/changes?after=${after}&through=1000`);
    assert.equal(pageResponse.headers.get("cache-control"), "no-store");
    const page = await pageResponse.json() as import("@palmagent/shared").TaskHistoryChangesResponse;
    assert.ok(page.events.length <= 200);
    catchup.push(...page.events.map((row) => row.seq));
    after = page.nextAfter ?? page.through;
  }
  assert.deepEqual(catchup, Array.from({ length: 500 }, (_, i) => i + 501));

  // An event written after the latest history page but before the stream opens
  // belongs to REST catch-up through the snapshot boundary.
  const racing = f.db.insertEvent("t", "tool_result", { text: "written after REST" }, 1001);
  const response = await f.app.request("/api/stream?task=t");
  const reader = response.body!.getReader();
  let buffer = new TextDecoder().decode((await reader.read()).value);
  const snapshot = JSON.parse(buffer.split("data: ")[1].split("\n")[0]);
  assert.equal(snapshot.historyThrough, racing.seq);
  assert.doesNotMatch(buffer, /id: \d+\ndata: .*"type":"event"/);
  const recovered = await f.app.request(`/api/tasks/t/history/changes?after=${latestPage.cursor}&through=${snapshot.historyThrough}`);
  const recoveredPage = await recovered.json() as import("@palmagent/shared").TaskHistoryChangesResponse;
  assert.deepEqual(recoveredPage.events.map((row) => row.seq), [racing.seq]);

  const live = f.db.insertEvent("t", "tool_result", { text: "live" }, 1002);
  f.hub.emitEvent(f.db.eventsAfterSeq("t", racing.seq, 1)[0]);
  while (!buffer.includes(`id: ${live.seq}\n`)) buffer += new TextDecoder().decode((await reader.read()).value);
  const ids = [...buffer.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
  assert.deepEqual(ids, [live.seq]);
  await reader.cancel();

  const collected: number[] = [];
  let before: number | null = 801;
  while (before !== null) {
    const pageResponse = await f.app.request(`/api/tasks/t/history?before=${before}`);
    assert.equal(pageResponse.headers.get("cache-control"), "no-store");
    const page = await pageResponse.json() as import("@palmagent/shared").TaskHistoryResponse;
    assert.ok(page.events.length <= 200);
    collected.unshift(...page.events.map((row) => row.seq));
    before = page.before;
  }
  assert.deepEqual(collected, Array.from({ length: 800 }, (_, i) => i + 1));
  assert.equal((await f.app.request("/api/tasks/missing/history")).status, 404);
  assert.equal((await f.app.request("/api/tasks/missing/history?before=2")).status, 404);
  for (const value of ["", "0", "-1", "1.5", "NaN", "9007199254740992"]) {
    assert.equal((await f.app.request(`/api/tasks/t/history?before=${value}`)).status, 400);
  }
  for (const value of ["", "-1", "1.5", "NaN", "9007199254740992"]) {
    assert.equal((await f.app.request(`/api/tasks/t/history/changes?after=${value}&through=1000`)).status, 400);
  }
  assert.equal((await f.app.request("/api/tasks/t/history/changes?after=2&through=1")).status, 400);
  assert.equal((await f.app.request("/api/tasks/t/history/changes?through=1")).status, 400);

  // A history page edge inside a streamed Markdown message moves to its start.
  for (let i = 0; i < 500; i++) f.db.insertEvent("t", "assistant_text", { text: i === 0 ? "```ts\n" : "content\n" }, 2000 + i);
  f.db.insertEvent("t", "assistant_text", { text: "```" }, 3000);
  const page = f.db.historyPage("t", f.db.eventCursor("t") + 1);
  assert.equal(page.events[0].seq, 1003);
  assert.equal(page.events.length, 501);
  assert.equal(page.before, 1003);
});

if (process.env.PALMAGENT_TEST_TASK_API) test("native metadata edits preserve pin slots and cannot reopen a merged pull request", async t => {
  const f = fixture(t, true, { withHistory: true });
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  const url = "https://github.com/example/repo/pull/1";
  for (const taskId of ["a", "b"]) f.db.insertTask({ taskId, repoId: "r", agent: "codex", prompt: "Question",
    permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    prs: [{ url, number: 1, repo: "example/repo", status: "open", checks: "unknown" }] });
  f.db.selectTaskOwner(f.native!);
  await f.service.init();
  const first = f.service.pin("a", true).pinnedAt;
  const second = f.service.pin("b", true).pinnedAt;
  assert.deepEqual(f.service.movePin("b", "a", "before").map(task => [task.taskId, task.pinnedAt]), [["b", first], ["a", second]]);
  f.service.pin("a", false);
  assert.throws(() => f.service.movePin("b", "a", "after"), /both chats must still be pinned/i);
  f.service.rename("a", "changed");
  f.service.applyPrStatuses("a", new Map([[url, { status: "merged" }]]));
  f.service.applyPrStatuses("a", new Map([[url, { status: "open" }]]));
  assert.equal(f.service.getTask("a").prs?.[0].status, "merged");
  assert.equal(f.db.getTask("a")?.prs?.[0].status, "merged");
  assert.equal(f.db.getTask("a")?.title, "changed");
});

if (process.env.PALMAGENT_TEST_TASK_API) test("native view restarts independently and the authenticated gateway serves private files and terminal frames", { timeout: 20_000 }, async t => {
  const f = fixture(t, true, { withHistory: true });
  const { staticDir, authOrigin: origin, cookieName } = f.settings;
  mkdirSync(staticDir);
  writeFileSync(join(staticDir, "index.html"), "shell");
  const view = new ViewHost({ binary: process.env.PALMAGENT_TEST_TASK_API, entry: "unused", execArgv: [], staticDir });
  t.after(() => view.close());
  const app = new Hono().use(view.proxy());
  const first = await view.restart();
  assert.equal(await (await app.request("/inbox")).text(), "shell");
  assert.equal((await app.request("/api/private")).status, 404);
  assert.notEqual((await view.restart()).pid, first.pid);
  f.db.createSession("owner", Date.now(), Date.now() + 60_000);
  const headers = { cookie: cookieName + "=owner", origin };
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "Question", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  const native = f.native!;
  f.db.selectTaskOwner(native);
  await f.service.init();
  const server = createServer(getRequestListener(f.app.fetch));
  f.closeListener(server);
  const gateway = await openGoGateway(server, { taskApiDir: f.dir }, { ...f.settings, dbPath: f.db.path, host: "localhost", port: 0 }, f);
  f.cleanup.push(() => gateway.close());
  const base = "http://localhost:" + gateway.port;
  const storage = createAttachmentStorage(native.attachments);
  storage.saveReplyFile("t", "download", Buffer.from("sample"));
  storage.saveReplyFile("t", "copy", Buffer.from("sample"));
  const file = native.attachments.deliveredImageId("t", "download")!;
  assert.equal(file, native.attachments.deliveredImageId("t", "copy"));
  assert.throws(() => createAttachmentStorage(native.attachments, { maxBytes: 6, minFreeBytes: 0, retentionMs: 0, unusedGraceMs: 0 })
    .saveReplyFile("t", "other", Buffer.from("another")), /storage is full/);
  storage.prune();
  const url = base + "/api/tasks/t/attachments/" + file;
  const forwarded = t.mock.method(f.service, "readAttachment");
  const response = await fetch(url, { headers: { ...headers, range: "bytes=-3" } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 3-5/6");
  assert.equal(await response.text(), "ple");
  assert.equal((await fetch(url, { headers: { ...headers, range: "bytes=6-" } })).status, 416);
  assert.equal((await fetch(url, { headers: { ...headers, range: "bytes=0-0,3-4" } })).status, 416);
  const path = join(f.dir, "state/attachments/palmagent.db", file);
  writeFileSync(path, "tamper");
  assert.equal((await fetch(url, { headers })).status, 404, "a matching byte count cannot override the digest");
  native.attachments.transaction(() => native.attachments.setAttachmentLifecycle(file, null, Date.now()));
  storage.prune();
  assert.equal(existsSync(path), false);
  assert.equal((await fetch(url, { headers })).status, 410);
  storage.saveReplyFile("t", "restored", Buffer.from("sample"));
  assert.equal(await (await fetch(url, { headers })).text(), "sample");
  assert.equal(forwarded.mock.callCount(), 0);
  const id = crypto.randomUUID();
  const stop = await unixTransport.listen(f.dir, id, channel => channel.onMessage(value => channel.send(value)));
  t.after(stop);
  const stream = base.replace("http:", "ws:") + "/api/terminals/" + id + "/stream";
  const ticket = native.terminalTicket("owner", id, f.dir);
  await assert.rejects(once(new WebSocket(stream, { headers: { ...headers, origin: "https://invalid.example" } }), "open"), /403/);
  const socket = new WebSocket(stream, { headers });
  t.after(() => socket.terminate());
  await once(socket, "open");
  socket.send(JSON.stringify({ type: "attach", ...ticket }));
  const input = { type: "input", epoch: 0, data: "one\ntwo" };
  socket.send(JSON.stringify(input, null, 2));
  assert.deepEqual(JSON.parse((await once(socket, "message"))[0].toString()), input);
  await assert.rejects(once(new WebSocket(stream, { headers }), "open"), /403/);
  const closed = once(socket, "close");
  await fetch(base + "/api/auth/logout", { method: "POST", headers });
  await closed;
  assert.equal((await fetch(url, { headers })).status, 401);
});

if (process.env.PALMAGENT_TEST_TASK_API) test("Go history stream follows committed Tasks across the private API", { timeout: 20_000 }, async t => {
  const f = fixture(t, true, { withHistory: true });
  const path = "/api/stream?task=t&format=transcript";
  f.db.createSession("owner", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=owner` };
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "Question", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  f.db.selectTaskOwner(f.native!);
  await f.service.init();
  const server = createServer(getRequestListener(f.app.fetch));
  f.closeListener(server);
  const api = { taskApiDir: f.dir };
  const settings = { ...f.settings, dbPath: f.db.path, host: "localhost", port: 0 };
  const gateway = await openGoGateway(server, api, settings, f, undefined, "0.1.0");
  const base = "http://localhost:" + gateway.port;
  const open = () => fetch(base + path, { headers });
  assert.equal((await fetch(base + path)).status, 401);
  const snapshots = await fetch(base + path + "&snapshots=1", { headers });
  assert.equal(snapshots.status, 200);
  await snapshots.body!.cancel();

  async function* frames(response: Response) {
    let pending = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body!) {
      pending += decoder.decode(chunk, { stream: true });
      let end;
      while ((end = pending.indexOf("\n\n")) >= 0) {
        const frame = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (frame.startsWith("data: ")) yield JSON.parse(frame.slice(6));
      }
    }
  }
  const cursor = t.mock.method(f.service, "eventCursor");
  const list = t.mock.method(f.service, "listTasks");
  const forwarded: string[] = [];
  server.on("request", req => { if (req.url?.startsWith("/api/stream")) forwarded.push(req.url); });
  const inbox = await fetch(base + "/api/stream?snapshots=1&taskChanges=1", { headers });
  const changes = frames(inbox);
  assert.deepEqual((await changes.next()).value.tasks.map((task: TaskState) => task.taskId), ["t"]);
  assert.equal(list.mock.callCount(), 0, "the private observer never constructs the initial inbox");
  f.hub.emitTaskChanges([{ ...f.db.getTask("t")!, title: "Changed" }], []);
  assert.equal((await changes.next()).value.tasks[0].title, "Changed");
  await changes.return(undefined);
  list.mock.restore();
  const response = await open();
  assert.equal(response.status, 200);
  const reader = frames(response);
  assert.equal((await reader.next()).value.historyThrough, 0);
  assert.equal(cursor.mock.callCount(), 0, "the gateway selects task and cursor together");
  cursor.mock.restore();
  const second = frames(await open());
  assert.equal((await second.next()).value.historyThrough, 0);
  assert.deepEqual(forwarded, [], "canonical subscribers do not open private per-browser streams");
  f.hub.emitTaskChanges([{ ...f.db.getTask("t")!, title: "Shared" }], []);
  for (const subscription of [reader, second]) {
    let next = await subscription.next();
    while (next.value?.type === "read-change") next = await subscription.next();
    assert.equal(next.value.tasks[0].title, "Shared");
    assert.equal(next.value.version, "0.1.0");
  }
  await second.return(undefined);
  // No TS Hub publication. Only outer commits may advance the private stream.
  const append = (text: string, ts: number) => f.db.appendAgentEvents("t", [{ taskId: "t", agent: "codex",
    kind: "assistant_text", payload: { text, messageId: "answer", phase: "final" }, ts }]);
  assert.throws(() => f.native!.transaction(() => { append("rolled back", 1); throw new Error("rollback"); }), /rollback/);
  for (let i = 1; i <= 64; i++) {
    append("private token", i);
  }
  let through = 0;
  while (through < 64) {
    const { value: frame, done } = await reader.next();
    assert.equal(done, false);
    assert.doesNotMatch(JSON.stringify(frame), /private token/);
    if (frame.type !== "history-change") continue;
    assert.equal(frame.taskId, "t");
    assert.ok(frame.through > through);
    through = frame.through;
  }
  assert.equal(through, 64);
  const pathChanges = "/api/tasks/t/history/changes?format=transcript&after=0&through=64";
  const mediated = await f.app.request(pathChanges, { headers });
  const fallback = t.mock.method(f.service, "conversationChanges");
  const patch = await fetch(base + pathChanges, { headers });
  assert.equal(patch.status, 200);
  const body = await patch.json();
  assert.deepEqual(body, await mediated.json());
  assert.match(JSON.stringify(body), /private token/);
  assert.doesNotMatch(JSON.stringify(body), /rolled back/);
  assert.equal(fallback.mock.callCount(), 0, "the gateway reads an active session in its own snapshot");
  assert.equal(patch.headers.get("content-security-policy"), mediated.headers.get("content-security-policy"));
  assert.equal(patch.headers.get("cache-control"), "no-store");
  const missing = "/api/tasks/missing";
  const delegated: string[] = [];
  server.on("request", req => { if (req.url?.startsWith("/api/tasks/")) delegated.push(req.url); });
  for (const suffix of ["", "/history?format=transcript", "/history/changes?format=transcript&after=0",
    "/history/steps?key=1", "/history/details?from=1&through=1"]) {
    const route = missing + suffix;
    const expected = await f.app.request(route, { headers });
    const actual = await fetch(base + route, { headers });
    assert.equal(actual.status, 404, route);
    assert.deepEqual(await actual.json(), await expected.json(), route);
    assert.equal(actual.headers.get("cache-control"), "no-store");
    assert.equal(actual.headers.get("content-security-policy"), mediated.headers.get("content-security-policy"));
  }
  assert.deepEqual(delegated, [], "an authenticated miss is conclusive in the gateway snapshot");
  assert.equal((await fetch(base + missing)).status, 401);
  const invalid = missing + "/history?format=transcript&before=0";
  assert.equal((await fetch(base + invalid, { headers })).status, 400);
  assert.deepEqual(delegated, [missing, invalid], "authentication and validation take precedence over absence");
  f.db.insertTask({ ...f.db.getTask("t")!, taskId: "legacy", origin: "pinky" });
  for (const id of ["p_thread", "pdeadbeef", "legacy"]) {
    const route = "/api/tasks/" + id + "/history?format=transcript";
    assert.equal((await fetch(base + route, { headers })).status, 404);
    assert.equal(delegated.at(-1), route, "Pinky IDs and other origins stay on the coordinator");
  }
  fallback.mock.resetCalls();
  assert.equal((await fetch(base + pathChanges.replace("after=0", "after=65"), { headers })).status, 400);
  assert.equal((await fetch(base + pathChanges)).status, 401);
  const expired = Date.now() - f.settings.sessionTtlMs - 1;
  f.db.createSession("absolute", expired, Date.now() + 60_000);
  f.authStore.recordActivity("absolute", Date.now(), "device");
  assert.equal((await fetch(base + pathChanges, { headers: { cookie: f.settings.cookieName + "=absolute" } })).status, 401);
  fallback.mock.resetCalls();
  f.authStore.recordActivity("owner", Date.now() - 61_000, "device");
  assert.equal((await fetch(base + pathChanges, { headers })).status, 200);
  assert.equal(fallback.mock.callCount(), 0, "activity is refreshed by the serialized Go writer");
  assert.ok(f.authStore.getSession("owner")!.lastActiveAt! > Date.now() - 60_000);
  const scoped = await fetch(base + pathChanges + "&taskId=another", { headers });
  assert.deepEqual(await scoped.json(), body, "internal parameters cannot replace public route identity");
  assert.equal(fallback.mock.callCount(), 0);
  const writer = new Database(f.db.path);
  t.after(() => writer.close());
  writer.prepare("INSERT INTO task_message_state(task_id,state) VALUES (?,?)").run("t", JSON.stringify({
    revision: 4, paused: true, runId: null, executionId: "private-owner",
    messages: ["queued", "delivered", "cancelled"].map((status, index) => ({
      id: String(index), status, mode: "queue", version: 1, text: "Hello\ud800", editingUntil: 7,
      fingerprint: "private-receipt", editToken: "private-token", pinkyDevice: "private-device",
    })),
  }));
  // The append loop intentionally bypasses the Hub. The gateway must
  // observe the committed activity time even before the TS cache catches up.
  const current = f.db.getTask("t")!;
  assert.equal((await (await fetch(base + "/api/tasks/t", { headers })).json()).task.lastActivityAt, current.lastActivityAt);
  for (const [method, route] of [["getTask", "/api/tasks/t"], ["listTasks", "/api/tasks"],
    ["listTasks", "/api/tasks?status=idle"], ["listTasks", "/api/tasks?status=failed"]] as const) {
    const expected = await (await f.app.request(route, { headers })).json();
    for (const task of expected.tasks ?? [expected.task]) task.lastActivityAt = current.lastActivityAt;
    const proxy = t.mock.method(f.service, method);
    const direct = await fetch(base + route, { headers });
    const value = await direct.json();
    assert.deepEqual(value, expected, route);
    assert.doesNotMatch(JSON.stringify(value), /private-/);
    assert.equal(proxy.mock.callCount(), 0, route);
    proxy.mock.restore();
  }
  assert.equal((await fetch(base + "/api/tasks?status=invalid", { headers })).status, 400);
  assert.equal((await fetch(base + "/api/tasks/t")).status, 401);
  const routinePath = "/api/routines";
  f.db.insertRoutine({ id: "daily", kind: "agent", agent: "codex", prompt: "Plan", repoId: "r",
    preset: "manual", schedule: "", permission: "read-only", enabled: true, createdAt: 1, updatedAt: 1 });
  f.db.insertRoutineRun({ routineId: "daily", firedAt: 2, status: "manual", taskId: "t" });
  for (const route of [routinePath, routinePath + "/daily", routinePath + "/daily/runs",
    "/api/usage", "/api/tasks/t/history?format=transcript", "/api/tasks/t/history/details?from=1&through=64"]) {
    assert.equal((await fetch(base + route)).status, 401);
    const original = await f.app.request(route, { headers });
    const direct = await fetch(base + route, { headers });
    assert.equal(direct.status, 200, route);
    assert.deepEqual(await direct.json(), await original.json(), route);
  }
  await reader.return(undefined);

  writer.exec("UPDATE tasks SET pr_urls=NULL, pr_url='https://github.com/example/project/pull/1' WHERE id='t'");
  const legacy = frames(await open());
  assert.equal((await legacy.next()).value.historyThrough, 64, "legacy records reopen through the full adapter");
  await legacy.return(undefined);
  writer.exec("UPDATE tasks SET pr_url=NULL WHERE id='t'");
  const spoofed = frames(await fetch(base + "/api/stream", { headers: { ...headers, "X-Palmagent-Observe": "inbox" } }));
  assert.deepEqual((await spoofed.next()).value.tasks.map((task: TaskState) => task.taskId), ["t"]);
  await spoofed.return(undefined);

  const resumedResponse = await open();
  assert.equal(resumedResponse.status, 200);
  const resumed = frames(resumedResponse);
  assert.equal((await resumed.next()).value.historyThrough, 64);
  await resumed.next(); // Initial limits revalidation.
  await fetch(base + "/api/auth/logout", { method: "POST", headers: { ...headers, origin: f.settings.authOrigin } });
  assert.equal((await fetch(base + pathChanges, { headers })).status, 401);
  assert.equal((await fetch(base + "/api/usage", { headers })).status, 401, "logout blocks cached usage");
  append("revoked", 65);
  assert.equal((await resumed.next()).done, true);
  f.db.createSession("owner", Date.now(), Date.now() + 60_000);
  const idle = frames(await open());
  await idle.next(); await idle.next();
  f.db.refreshSession("owner", Date.now() - 1);
  assert.equal((await idle.next()).done, true, "an external session change interrupts an idle stream");
  f.db.refreshSession("owner", Date.now() + 60_000);
  const liveResponse = await open();
  assert.equal(liveResponse.status, 200);
  const live = frames(liveResponse);
  await live.next();
  await live.next();
  writer.prepare("UPDATE conversation_rows SET wire_json='{}' WHERE task_id=?").run("t");
  const damaged = await fetch(base + "/api/tasks/t/history?format=transcript", { headers });
  assert.equal(damaged.status, 503, "an invalid projection envelope cannot escape as a 200");
  await gateway.close();
  assert.equal(await live.next().then(r => r.done, () => true), true, "Go shutdown closes the browser stream for recovery");
});

if (process.env.PALMAGENT_TEST_TASK_API) test("retained Task decisions commit only after provider delivery and preserve newer prompts", async t => {
  const f = fixture(t, false, { withHistory: true, withJournal: true });
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.selectTaskOwner(f.native!);
  await f.service.init();
  const post = (path: string, body: object) => f.app.request("/api/tasks" + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const input = { repoId: "r", agent: "codex", prompt: "Test", clientRequestId: "dfcb6da9-20b0-4079-867a-23f5eb25f612" };
  assert.equal((await post("", { ...input, accountId: "unavailable" })).status, 400);
  const created = await post("", input);
  assert.equal(created.status, 201);
  const { taskId } = (await created.json()).task;
  const path = "/" + taskId;
  const host = new ExecutionStore(join(f.dir, "runs"));
  const observer = new Database(f.db.path, { readonly: true });
  t.after(() => { host.close(); observer.close(); });
  const runs = () => host.list();
  await t.waitFor(() => assert.equal(runs()[0]?.state, "starting"));
  const [run] = runs();
  host.attachJournal(process.env.PALMAGENT_TEST_TASK_API!, () => {}, () => assert.fail("host disconnected"), run.id);
  assert(host.claim(run.id));
  host.append(run.id, { taskId, kind: "status", payload: { subtype: "execution_started" } });
  const events = Array.from({ length: 64 }, (_, i) => ({ kind: "assistant_text" as const, taskId,
    payload: { text: String(i) + " ", messageId: "m", phase: "final" as const } }));
  assert.equal(await host.provider(run, undefined, events), false);
  const prompt = (requestId: string) => host.append(run.id, { taskId, kind: "approval_request", payload: { requestId, tool: "read" } });
  const approve = (requestId: string) => post(path + "/approve", { requestId, decision: "approve", scope: "turn" });
  const task = () => f.service.getTask(taskId);
  const approvals = () => observer.prepare("SELECT decision, request_json FROM approvals WHERE task_id=?").all(taskId) as { decision: string; request_json: string }[];
  const nextCommand = () => t.waitFor(() => {
    const [command] = host.pending(run.id);
    assert(command);
    return command;
  });
  prompt("p1");
  await t.waitFor(() => assert.equal(task().pendingApproval?.requestId, "p1"));
  assert.equal((await post("", input)).status, 201);
  assert.equal(runs().length, 1);
  const text = observer.prepare("SELECT json_extract(payload_json,'$.text') FROM events WHERE task_id=? AND kind='assistant_text' ORDER BY seq");
  assert.deepEqual(text.pluck().all(taskId), events.map(e => e.payload.text));
  const ack = t.mock.method(f.native!, "captured", () => {});
  for (const text of ["[report](", "/tmp/report.html)"]) {
    await host.provider(run, undefined, [{ taskId, kind: "assistant_text", payload: { messageId: "file", text, phase: "final" } }]);
    await t.waitFor(() => assert.equal(ack.mock.callCount(), text.startsWith("[") ? 1 : 2));
  }
  const captures = f.native!.replyCaptures();
  assert.equal(captures.length, 2);
  const { revision } = captures[1];
  assert.equal(f.db.revisedReplyOutputs(taskId, revision, revision)[0].text, "[report](/tmp/report.html)");
  ack.mock.restore();
  for (const item of captures) f.native!.captured(taskId, item.revision);
  assert.deepEqual(f.native!.replyCaptures(), []);
  assert.equal((await approve("stale")).status, 409);
  const rejected = approve("p1");
  const first = await nextCommand();
  assert.equal((await approve("p1")).status, 409);
  assert.deepEqual(approvals(), []);
  host.settle(run.id, first.id, "rejected");
  assert.equal((await rejected).status, 409);
  assert.equal(task().pendingApproval?.requestId, "p1");
  const accepted = approve("p1");
  const second = await nextCommand();
  // A provider can request a second permission before recording delivery of the first.
  host.append(run.id, { taskId, kind: "status", payload: { subtype: "approval_resolved", requestId: "p1" } });
  prompt("p2");
  host.settle(run.id, second.id, "delivered");
  assert.equal((await accepted).status, 200);
  assert.equal(task().pendingApproval?.requestId, "p2");
  assert.equal(approvals().length, 1);
  assert.deepEqual(JSON.parse(approvals()[0].request_json), { request: { requestId: "p1", tool: "read" }, scope: "turn" });
  const uncertain = approve("p2");
  host.settle(run.id, (await nextCommand()).id, "unknown");
  assert.equal((await uncertain).status, 409);
  assert.equal((await approve("p2")).status, 409);
  assert.equal(task().pendingApproval?.requestId, "p2");
  assert.equal(approvals().length, 1);
});

test("display-record history is bounded and its scoped stream invalidates durable records", async t => {
  let reads = 0, fail = false;
  const ready = () => {
    reads++;
    const projection = observer.prepare("SELECT cursor FROM conversation_state WHERE task_id = ?").get("t") as { cursor: number };
    assert.equal(projection.cursor, f.db.eventCursor("t"), "the owner commits projection refresh before native reads");
    assert.equal(observer.prepare("SELECT 1 FROM conversation_dirty WHERE task_id = ?").get("t"), undefined);
    if (fail) throw new ApplicationError("service_unavailable", "Task transcript is temporarily unavailable");
  };
  const transcriptReader: TaskTranscriptReader = {
    async conversationSteps(id, key, after) { ready(); return f.db.conversationSteps(id, key, after); },
    async conversationPage(id, before) { ready(); return f.db.conversationPage(id, before); },
    async conversationChanges(id, after, through, afterKey) { ready(); return f.db.conversationChanges(id, after, through, afterKey); },
  };
  const f = fixture(t, true, {}, undefined, undefined, undefined, transcriptReader);
  const observer = new Database(f.db.path, { readonly: true });
  t.after(() => observer.close());
  const now = Date.now(); f.db.createSession("transcript-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=transcript-session` };
  const request = (path: string) => f.app.request(path, { headers });
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "Original request", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  for (let i = 0; i < 40; i++) {
    f.db.insertEvent("t", "status", { subtype: "followup", text: `Question ${i}` }, i);
    f.db.insertEvent("t", "assistant_text", { text: `Answer ${i}`, messageId: `answer-${i}`, phase: "final" }, i);
  }
  await f.service.init();
  for (const path of ["history?format=transcript", "history/changes?format=transcript&after=0"]) {
    assert.equal((await f.app.request(`/api/tasks/t/${path}`)).status, 401);
    assert.equal((await request(`/api/tasks/missing/${path}`)).status, 404);
  }
  assert.equal((await request("/api/tasks/t/history/changes?format=transcript&after=2&through=1")).status, 400);
  assert.equal(reads, 0, "authenticate and validate before reading the native projection");
  const response = await request("/api/tasks/t/history?details=summary&format=transcript");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const page = await response.json() as import("@palmagent/shared").TaskHistoryResponse;
  assert.equal(page.transcript!.length, 30);
  assert.equal(page.before, 51);
  assert.deepEqual(page.events, []);
  assert.equal(reads, 1);
  const stream = await request("/api/stream?task=t&format=transcript");
  const reader = stream.body!.getReader();
  let text = new TextDecoder().decode((await reader.read()).value);
  assert.ok(text.includes('"historyThrough":80'));
  const live = f.db.insertEvent("t", "assistant_text", { text: " extended", messageId: "answer-39", phase: "final" }, 100);
  f.hub.emitEvent(f.db.eventsAfterSeq("t", 80)[0]);
  while (!text.includes('"type":"history-change"')) text += new TextDecoder().decode((await reader.read()).value);
  assert.ok(text.includes(`"through":${live.seq}`));
  assert.ok(!text.includes("extended"), "compact streams must not resend raw token or tool payloads");
  await reader.cancel();
  const changes = await request(`/api/tasks/t/history/changes?format=transcript&after=80&through=${live.seq}`);
  const patch = await changes.json() as import("@palmagent/shared").TaskHistoryChangesResponse;
  assert.equal(patch.transcript!.length, 1);
  assert.equal(reads, 2);
  assert.equal(patch.transcript![0].key, 80);
  assert.ok(JSON.stringify(patch).includes("Answer 39 extended"));
  assert.equal((await request("/api/tasks/missing/history?format=transcript")).status, 404);
  for (const path of ["history/items?key=0", "history/content?key=1&offset=0&version=bad", "history/changes?format=transcript&after=0&afterKey=-1"]) {
    assert.equal((await request(`/api/tasks/t/${path}`)).status, 400);
  }
  fail = true;
  for (const path of ["history?format=transcript", "history/changes?format=transcript&after=0"]) {
    const failed = await request(`/api/tasks/t/${path}`);
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { error: "Task transcript is temporarily unavailable", code: "service_unavailable" });
  }
});

test("legacy compact history returns the complete conversation and defers tool payloads until expansion", async (t) => {
  let reads = 0, fail = false;
  const activityReader: TaskActivityReader = { async activityDetails(id, from, through) {
    reads++;
    if (fail) throw new ApplicationError("service_unavailable", "Task activity is temporarily unavailable");
    return f.db.activityDetails(id, from, through);
  } };
  const f = fixture(t, true, {}, undefined, undefined, activityReader);
  const now = Date.now(); f.db.createSession("activity-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=activity-session` };
  const request = (path: string) => f.app.request(path, { headers });
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "Original request", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  f.db.insertEvent("t", "status", { subtype: "dispatch", text: "Original request" }, 1);
  for (let i = 0; i < 300; i++) {
    f.db.insertEvent("t", "tool_call", { id: `tool-${i}`, name: "Read", input: { path: "fixture.txt" } }, i + 2);
    f.db.insertEvent("t", "tool_result", { tool_use_id: `tool-${i}`, output: `Detail ${i}: ${"content ".repeat(500)}`, is_error: i === 0 }, i + 2);
  }
  f.db.insertEvent("t", "assistant_text", { text: "Complete answer", phase: "final" }, 302);
  await f.service.init();

  assert.equal((await f.app.request("/api/tasks/t/history/details?from=1&through=2")).status, 401);
  assert.equal((await request("/api/tasks/missing/history/details?from=1&through=2")).status, 404);
  for (const range of ["from=0&through=1", "from=2&through=1", "from=1&through=9007199254740992"]) {
    assert.equal((await request(`/api/tasks/t/history/details?${range}`)).status, 400);
  }
  assert.equal(reads, 0, "authentication, task existence and range validation precede native reads");
  const response = await request("/api/tasks/t/history?details=summary");
  assert.equal(response.status, 200);
  const compact = await response.json() as import("@palmagent/shared").TaskHistoryResponse;
  assert.equal(compact.cursor, 602);
  assert.equal(compact.before, null, "collapsed work must not paginate the conversation");
  assert.deepEqual(compact.events.map(row => row.seq), Array.from({ length: 602 }, (_, i) => i + 1));
  assert.deepEqual(compact.events[0].event.payload, { subtype: "dispatch", text: "Original request" });
  assert.deepEqual(compact.events.at(-1)!.event.payload, { text: "Complete answer", phase: "final" });
  assert.ok(compact.events.slice(1, -1).every(row => row.detailsDeferred));
  assert.deepEqual(compact.events[1].event.payload, { id: "tool-0", name: "Read", traceTitle: "Read fixture.txt" });
  assert.deepEqual(compact.events[2].event.payload, { tool_use_id: "tool-0", is_error: true });
  assert.doesNotMatch(JSON.stringify(compact), /Detail \d+|content /);

  const detailsResponse = await request("/api/tasks/t/history/details?from=2&through=601");
  const details = await detailsResponse.json() as import("@palmagent/shared").TaskActivityDetailsResponse;
  assert.equal(detailsResponse.status, 200);
  assert.equal(detailsResponse.headers.get("cache-control"), "no-store");
  assert.equal(reads, 1);
  assert.equal(details.events.length, 600, "one Activity expansion covers more than a raw history page");
  assert.deepEqual(details.events[0].event.payload, { id: "tool-0", name: "Read", input: { path: "fixture.txt" } });
  assert.match(JSON.stringify(details.events.at(-1)!.event.payload), /Detail 299:/);

  const verboseResponse = await request("/api/tasks/t/history?details=full");
  const verbose = await verboseResponse.json() as import("@palmagent/shared").TaskHistoryResponse;
  assert.equal(verbose.events.length, 200);
  assert.equal(verbose.before, 403, "Verbose retains bounded full-payload pages");
  fail = true;
  const unavailable = await request("/api/tasks/t/history/details?from=1&through=601");
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "Task activity is temporarily unavailable", code: "service_unavailable" });
});

test("snapshot-only inbox streams omit historical and live event bodies", async (t) => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  f.db.insertEvent("t", "assistant_text", { text: "unused history" }, 1);
  await f.service.init();
  const response = await f.app.request("/api/stream?snapshots=1");
  const reader = response.body!.getReader();
  const initial = new TextDecoder().decode((await reader.read()).value);
  assert.match(initial, /"type":"tasks"/);
  f.hub.emitEvent({ id: 2, seq: 2, event: { taskId: "t", agent: "codex", ts: 1, kind: "assistant_text", payload: { text: "unused" } } });
  f.hub.emitTasks([]);
  const next = new TextDecoder().decode((await reader.read()).value);
  assert.match(next, /"type":"tasks"/);
  assert.ok(!next.includes('"type":"event"'));
  f.hub.emitReadChange({ type: "read-change", usage: true });
  const readChange = new TextDecoder().decode((await reader.read()).value);
  assert.match(readChange, /"type":"read-change","usage":true/);
  f.hub.emitReadChange({ type: "read-change", terminals: true });
  assert.match(new TextDecoder().decode((await reader.read()).value), /"terminals":true/);
  await reader.cancel();
});

test("display-only task edits leave reads alone; repo deletion signals persisted changes", async t => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "archived", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const changes: import("@palmagent/shared").SseReadChangeFrame[] = [];
  f.hub.onReadChange(change => changes.push(change));
  f.service.rename("t", "New title");
  assert.deepEqual(changes, []);
  f.service.deleteRepo("r");
  assert.deepEqual(changes, [{ type: "read-change", repos: true, usage: true, routines: true }]);
  assert.deepEqual(await f.service.usage(), []);
});

test("task previews require a session and serve bounded text, raster images or isolated HTML inside the task directory", async (t) => {
  const f = fixture(t);
  const cwd = join(f.dir, "task");
  mkdirSync(cwd);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
  writeFileSync(join(cwd, "preview #1.png"), png);
  writeFileSync(join(f.dir, "outside.png"), png);
  writeFileSync(join(cwd, "pretend.png"), "<svg onload='alert(1)'></svg>");
  writeFileSync(join(cwd, "large.png"), Buffer.alloc(5 * 1024 * 1024 + 1));
  symlinkSync(join(f.dir, "outside.png"), join(cwd, "escape.png"));
  symlinkSync(f.dir, join(cwd, "outside-dir"));
  symlinkSync(join(cwd, "preview #1.png"), join(cwd, "inside.png"));
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "images", repoId: "r", agent: "codex", prompt: "fixture", worktreePath: cwd,
    permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const now = Date.now();
  f.db.createSession("image-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=image-session` };
  const url = (path: string) => `/api/tasks/images/image?${new URLSearchParams({ path })}`;
  assert.equal((await f.app.request(url("preview #1.png"))).status, 401);
  for (const path of ["preview #1.png", "inside.png", join(cwd, "preview #1.png")]) {
    const response = await f.app.request(url(path), { headers });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
  }
  for (const path of ["../outside.png", join(f.dir, "outside.png"), "escape.png", "outside-dir/outside.png", "missing.png", ".", "https://example.invalid/image.png"]) {
    assert.equal((await f.app.request(url(path), { headers })).status, 404, path);
  }
  assert.equal((await f.app.request(url("pretend.png"), { headers })).status, 415);
  assert.equal((await f.app.request(url("large.png"), { headers })).status, 413);
  for (const query of ["", "?path=", "?path=%00", `?path=${"a".repeat(4097)}`]) {
    assert.equal((await f.app.request(`/api/tasks/images/image${query}`, { headers })).status, 400);
  }
  assert.equal((await f.app.request("/api/tasks/missing/image?path=preview.png", { headers })).status, 404);
  const file = (path: string) => `/api/tasks/images/file?${new URLSearchParams({ path })}`;
  const source = "<b>plain text</b>\nsecond line";
  writeFileSync(join(cwd, "sample.ts"), source);
  assert.equal((await f.app.request(file("sample.ts"))).status, 401);
  for (const path of ["sample.ts", join(cwd, "sample.ts")]) {
    const response = await f.app.request(file(path), { headers });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type")!, /^application\/json/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(await response.json(), { text: source });
  }
  for (const path of ["../outside.png", "escape.png", "missing.ts"]) {
    assert.equal((await f.app.request(file(path), { headers })).status, 404);
  }
  assert.equal((await f.app.request(file("preview #1.png"), { headers })).status, 415);
  assert.equal((await f.app.request(file("large.png"), { headers })).status, 413);
  const info = (path: string) => `/api/tasks/images/file-info?${new URLSearchParams({ path })}`;
  const download = (path: string, revision: string) => `/api/tasks/images/file-download?${new URLSearchParams({ path, revision })}`;
  const name = "보고서 (final).pdf";
  const pdf = Buffer.from("%PDF-1.7\nfixture");
  writeFileSync(join(cwd, name), pdf);
  assert.equal((await f.app.request(info(name))).status, 401);
  const details = await (await f.app.request(info(name), { headers })).json();
  assert.deepEqual(details, { name, size: pdf.length, revision: details.revision });
  assert.equal((await f.app.request(download(name, details.revision))).status, 401);
  const saved = await f.app.request(download(name, details.revision), { headers });
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get("content-type"), "application/octet-stream");
  assert.equal(decodeURIComponent(saved.headers.get("content-disposition")!), "attachment; filename*=UTF-8''" + name);
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()), pdf);
  writeFileSync(join(cwd, name), "updated document");
  assert.equal((await f.app.request(download(name, details.revision), { headers })).status, 409);
  const large = await (await f.app.request(info("large.png"), { headers })).json();
  assert.equal(large.text, undefined);
  const original = await f.app.request(download("large.png", large.revision), { headers });
  assert.equal((await original.arrayBuffer()).byteLength, large.size);
  for (const path of ["escape.png", "../outside.png", "."]) {
    assert.equal((await f.app.request(info(path), { headers })).status, 404);
    assert.equal((await f.app.request(download(path, details.revision), { headers })).status, 404);
  }
  const preview = (path: string) => `/api/tasks/images/visualization?${new URLSearchParams({ path })}`;
  const html = "<button>Inspect</button>";
  writeFileSync(join(cwd, "spec.html"), html);
  writeFileSync(join(f.dir, "outside.html"), html);
  symlinkSync(join(f.dir, "outside.html"), join(cwd, "escape.html"));
  symlinkSync(join(cwd, "preview #1.png"), join(cwd, "alias.html"));
  assert.equal((await f.app.request(preview("spec.html"))).status, 401);
  const document = await f.app.request(preview(join(cwd, "spec.html")), { headers });
  assert.equal(document.status, 200);
  assert.equal(await document.text(), html);
  assert.match(document.headers.get("content-type")!, /^text\/html/);
  assert.equal(document.headers.get("cache-control"), "no-store");
  assert.equal(document.headers.get("x-frame-options"), "SAMEORIGIN");
  const policy = document.headers.get("content-security-policy")!.split("; ");
  for (const directive of ["sandbox allow-scripts", "default-src 'none'", "script-src 'unsafe-inline'", "frame-ancestors 'self'"]) {
    assert.ok(policy.includes(directive), directive);
  }
  assert.equal((await f.app.request(preview("escape.html"), { headers })).status, 404);
  assert.equal((await f.app.request(preview("alias.html"), { headers })).status, 415);
  await f.app.request("/api/auth/logout", { method: "POST", headers });
  assert.equal((await f.app.request(url("preview #1.png"), { headers })).status, 401);
});


test("provider image and HTML previews stay scoped to the registered session", async t => {
  const f = fixture(t), cwd = join(f.dir, "task"), home = join(f.dir, "provider");
  const sessionId = "11111111-1111-4111-8111-111111111111", otherId = "22222222-2222-4222-8222-222222222222";
  for (const directory of [cwd, home]) mkdirSync(directory);
  const originalEnv = process.env;
  process.env = { ...originalEnv, CODEX_HOME: home, CLAUDE_CONFIG_DIR: home, CODEX_THREAD_ID: sessionId };
  delete process.env.CLAUDE_SESSION_ID;
  t.after(() => { process.env = originalEnv; });
  const printed = t.mock.method(console, "log", () => {});
  async function outputDir(...args: string[]): Promise<string> {
    await sessionCommand(["output-dir", "--cwd", cwd, ...args]);
    return printed.mock.calls.at(-1)!.arguments[0];
  }
  const generated = await outputDir();
  assert.equal(generated, join(home, "generated_images", sessionId));
  assert.equal(existsSync(generated), false);
  assert.equal(await outputDir("--ensure"), generated);
  await assert.rejects(outputDir("--session-id", otherId, "--ensure"), /current native session/);
  const other = join(home, "generated_images", otherId);
  mkdirSync(other);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
  for (const path of [join(generated, "comparison #1.png"), join(other, "other.png"), join(home, "private.png"), join(cwd, "local.png")]) writeFileSync(path, png);
  writeFileSync(join(generated, "pretend.png"), "<svg onload='alert(1)'></svg>");
  writeFileSync(join(generated, "large.png"), Buffer.alloc(5 * 1024 * 1024 + 1));
  symlinkSync(join(other, "other.png"), join(generated, "escape.png"));
  symlinkSync(home, join(generated, "escape-dir"));
  f.db.insertRepo({ id: "r", name: "fixture", path: cwd, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const [taskId, agent, registered] of [["imported", "codex", true], ["ordinary", "codex", false], ["claude", "claude", true]] as const) {
    f.db.insertTask({ taskId, repoId: "r", agent, prompt: "fixture", worktreePath: cwd, sessionId,
      ...(registered ? { sessionControl: { owner: "local" as const, home, transcript: join(home, "session.jsonl"), cursor: 0, prefixHash: "fixture" } } : {}),
      permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  }
  await f.service.init();
  f.db.createSession("image-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=image-session` };
  const url = (path: string, id = "imported") => `/api/tasks/${id}/image?${new URLSearchParams({ path })}`;
  const project = join(home, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  process.env.CLAUDE_SESSION_ID = sessionId;
  await assert.rejects(outputDir("--ensure"), /Both sessions.*--agent/);
  delete process.env.CODEX_THREAD_ID;
  await assert.rejects(outputDir("--ensure"), /--cwd/);
  assert.equal(existsSync(project), false);
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, sessionId + ".jsonl"), "");
  const redirected = join(f.dir, "redirected");
  mkdirSync(redirected);
  symlinkSync(redirected, join(project, sessionId));
  await assert.rejects(outputDir("--ensure"));
  assert.equal(existsSync(join(redirected, "tool-results")), false);
  rmSync(join(project, sessionId));
  const toolResults = await outputDir("--ensure");
  assert.equal(toolResults, join(project, sessionId, "tool-results"));
  delete process.env.CLAUDE_SESSION_ID;
  await assert.rejects(outputDir(), /--agent and --session-id/);
  assert.equal(await outputDir("--agent", "claude", "--session-id", sessionId), toolResults);
  writeFileSync(join(toolResults, "result.png"), png);
  assert.equal((await f.app.request(url(join(toolResults, "result.png"), "claude"), { headers })).status, 200);

  const visualization = (id: string, path: string) => `/api/tasks/${id}/visualization?${new URLSearchParams({ path })}`;
  for (const [id, directory] of [["imported", generated], ["claude", toolResults]]) {
    const path = join(directory, "design #1.html");
    const html = `<p>${id}</p>`;
    writeFileSync(path, html);
    const response = await f.app.request(visualization(id, path), { headers });
    assert.equal(await response.text(), html);
    assert.match(response.headers.get("content-security-policy") ?? "", /sandbox allow-scripts/);
    const wrongProvider = id === "claude" ? "imported" : "claude";
    assert.equal((await f.app.request(visualization(wrongProvider, path), { headers })).status, 404);
    assert.equal((await f.app.request(visualization("ordinary", path), { headers })).status, 404);
  }
  const neighbor = join(project, otherId, "tool-results");
  mkdirSync(neighbor, { recursive: true });
  writeFileSync(join(neighbor, "draft.html"), "<p>Another session</p>");
  symlinkSync(neighbor, join(toolResults, "linked"));
  assert.equal((await f.app.request(visualization("claude", join(toolResults, "linked", "draft.html")), { headers })).status, 404);
  const path = join(generated, "comparison #1.png");
  assert.equal((await f.app.request(url(path))).status, 401);
  const image = await f.app.request(url(path), { headers });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(image.headers.get("cache-control"), "no-store");
  assert.equal(image.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  for (const id of ["ordinary", "claude"]) assert.equal((await f.app.request(url(path, id), { headers })).status, 404);
  for (const path of [join(other, "other.png"), join(home, "private.png"), join(generated, "escape.png"), join(generated, "escape-dir/private.png")]) {
    assert.equal((await f.app.request(url(path), { headers })).status, 404, path);
  }
  assert.equal((await f.app.request(url(join(generated, "pretend.png")), { headers })).status, 415);
  assert.equal((await f.app.request(url(join(generated, "large.png")), { headers })).status, 413);
  assert.equal((await f.app.request(url("local.png"), { headers })).status, 200);
  const snapshot = (message: number) => f.app.request(url("local.png") + "&message=" + message, { headers });
  const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());
  assert.deepEqual(await bytes(await snapshot(1)), png);
  const revised = Buffer.concat([png, Buffer.from("revision")]);
  writeFileSync(join(cwd, "local.png"), revised);
  assert.deepEqual(await bytes(await snapshot(2)), revised);
  rmSync(join(cwd, "local.png"));
  assert.deepEqual(await bytes(await snapshot(1)), png);
  assert.deepEqual(await bytes(await snapshot(2)), revised);
  assert.equal((await f.app.request(url("local.png", "ordinary") + "&message=1", { headers })).status, 404);
  writeFileSync(join(cwd, "local.png"), png);
  const report = join(generated, "result.pdf");
  writeFileSync(report, "saved");
  const [reply] = f.db.appendAgentEvents("imported", [{ taskId: "imported", agent: "codex", kind: "assistant_text",
    ts: Date.now(), payload: { text: `[Result](sandbox:${report})` } }]);
  const query = new URLSearchParams({ path: report, message: String(reply.seq) });
  const info = await f.app.request(`/api/tasks/imported/file-info?${query}`, { headers });
  assert.equal(info.status, 200);
  query.set("revision", (await info.json()).revision);
  rmSync(report);
  const download = (task: string) => f.app.request(`/api/tasks/${task}/file-download?${query}`, { headers });
  assert.equal((await download("ordinary")).status, 404);
  assert.equal(await (await download("imported")).text(), "saved");
  query.delete("message");
  assert.equal((await download("imported")).status, 404);
  // Even the expected session directory cannot be redirected to another directory.
  rmSync(generated, { recursive: true }); symlinkSync(other, generated);
  await assert.rejects(outputDir("--agent", "codex", "--session-id", sessionId, "--ensure"));
  assert.equal((await f.app.request(url(join(generated, "other.png")), { headers })).status, 404);
  assert.equal((await f.app.request(url("local.png"), { headers })).status, 200);
});

test("a session delivers a temporary image through the CLI and keeps its original link after removal", async t => {
  const f = fixture(t), cwd = join(f.dir, "workspace"), home = join(f.dir, "provider");
  for (const dir of [cwd, home]) mkdirSync(dir);
  f.db.insertRepo({ id: "r", name: "Fixture", path: cwd, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["producer", "neighbor"]) {
    f.db.insertTask({ taskId, repoId: "r", agent: "codex", prompt: "Image", worktreePath: cwd, sessionId: taskId,
      sessionControl: { owner: "local", home, transcript: "", cursor: 0, prefixHash: "" },
      permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  }
  await f.service.init();
  f.db.createSession("delivery-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=delivery-session` };
  const file = join(f.dir, "temporary #1.png");
  const png = readFileSync(new URL("../../../web/public/icon-512.png", import.meta.url));
  writeFileSync(file, png);
  const preview = (task: string) => `/api/tasks/${task}/image?${new URLSearchParams({ path: file })}`;
  assert.equal((await f.app.request(preview("producer"), { headers })).status, 404);
  const cli = fileURLToPath(new URL("../../src/bootstrap/cli.ts", import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", cli, "session", "attach-image",
    "--file", file, "--cwd", cwd], { env: { ...process.env, CLAUDE_SESSION_ID: undefined, CODEX_THREAD_ID: "producer", CODEX_HOME: home } });
  const staged = /!\[Delivered image\]\(sandbox:(\/[^)]+)\)/.exec(stdout)?.[1];
  assert.ok(staged, stdout);
  const url = (task: string) => `/api/tasks/${task}/image?${new URLSearchParams({ path: staged })}`;
  rmSync(file);
  assert.equal((await f.app.request(preview("producer"))).status, 401);
  assert.equal((await f.app.request(url("neighbor"), { headers })).status, 404);
  for (const link of [url("producer"), preview("producer")]) {
    const reply = await f.app.request(link, { headers });
    assert.equal(reply.status, 200);
    assert.deepEqual(Buffer.from(await reply.arrayBuffer()), png);
  }
  assert.equal((await f.app.request(preview("neighbor"), { headers })).status, 404);
});

test("browser terminal access fails closed when sign-in is disabled", async (t) => {
  const f = fixture(t, false);
  for (const method of ["GET", "POST"]) {
    const response = await f.app.request("/api/terminals", { method });
    assert.equal(response.status, 403);
  }
});

test("skill discovery is authenticated and bound to the task's provider home and worktree", async t => {
  const f = fixture(t, false);
  const seen: unknown[] = [];
  f.service.skillCatalog!.list = async env => { seen.push(env); return { skills: [] }; };
  const now = Date.now();
  f.db.insertRepo({ id: "skills-repo", name: "Example", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: now });
  f.db.insertTask({ taskId: "skills-task", repoId: "skills-repo", agent: "codex", prompt: "Hello", status: "idle", interrupted: false,
    permission: "read-only", createdAt: now, updatedAt: now, lastActivityAt: now, worktreePath: join(f.dir, "worktree"),
    sessionControl: { owner: "palmagent", home: join(f.dir, "profile"), transcript: "", cursor: 0, prefixHash: "" } });
  await f.service.init();
  const res = await f.app.request("/api/skills?taskId=skills-task");
  assert.equal(res.status, 200); assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(seen, [{ agent: "codex", cwd: join(f.dir, "worktree"), home: join(f.dir, "profile") }]);
  assert.equal((await f.app.request("/api/skills?repoId=skills-repo&agent=claude")).status, 200);
  assert.equal((await f.app.request("/api/skills?taskId=missing")).status, 404);
  assert.equal((await f.app.request("/api/skills?taskId=skills-task&repoId=skills-repo")).status, 400);
  assert.equal((await f.app.request("/api/skills?cwd=/arbitrary")).status, 400);
  const secured = fixture(t);
  assert.equal((await secured.app.request("/api/skills?taskId=skills-task")).status, 401);
});

test("stopping or cancelling during skill revalidation never starts a provider", async t => {
  for (const action of ["stop", "cancel"] as const) {
    const f = fixture(t, false);
    f.db.insertRepo({ id: "skills-race", name: "Example", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
    let reject!: (error: Error) => void;
    f.service.skillCatalog!.resolve = () => new Promise((_resolve, fail) => { reject = fail; });
    const task = f.service.createTask({ repoId: "skills-race", agent: "codex", prompt: "Check", skills: [{ id: "skill", name: "check", source: "repo" }] });
    assert.equal(task.status, "queued");
    f.service[action](task.taskId);
    reject(new Error("Skill was removed"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.service.getTask(task.taskId).status, action === "stop" ? "idle" : "cancelled");
  }
});

test("retrying an accepted skill message returns its receipt after plugin removal", async t => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "skill-retry", name: "Example", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "skill-retry-task", repoId: "skill-retry", agent: "codex", prompt: "Hello", status: "idle", interrupted: false,
    permission: "read-only", createdAt: 1, updatedAt: 1, lastActivityAt: 1, worktreePath: f.dir });
  await f.service.init();
  // Keep the submitted prompt queued behind an existing run during the receipt retry.
  f.service.messages.beginRun("skill-retry-task");
  const skill = { id: "selected", name: "check", source: "repo" };
  let discoveries = 0;
  f.service.skillCatalog!.resolve = async () => { if (++discoveries > 1) throw Error("Plugin removed"); return [skill]; };
  const request = { clientMessageId: "d882c3fc-d8c5-4df5-8f2b-3877de3d5823", mode: "queue", expectedRunId: null, text: "", authoredText: true, skills: [skill] };
  const post = (body: unknown) => f.app.request("/api/tasks/skill-retry-task/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await post(request)).status, 202);
  assert.equal((await post(request)).status, 202);
  assert.equal(discoveries, 1);
  assert.equal((await post({ ...request, text: "Different intent" })).status, 409);
  assert.equal((await post({ ...request, skills: [{ ...skill, id: "other" }] })).status, 409);
  assert.equal((await post({ ...request, skills: [] })).status, 400);
});


test("stored attachments require authentication and task membership, survive archive, and disappear with the Space", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["stored", "other"]) f.db.insertTask({ taskId, repoId: "r", agent: "codex", prompt: "fixture", worktreePath: f.dir,
    permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const image = { mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==" };
  const [ref] = f.service.attachments.save("stored", [image])!;
  const path = `/api/tasks/stored/attachments/${ref.id}`;
  assert.equal((await f.app.request(path)).status, 401);
  f.db.createSession("attachment-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=attachment-session` };
  const response = await f.app.request(path, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(image.data, "base64"));
  assert.equal((await f.app.request(`/api/tasks/other/attachments/${ref.id}`, { headers })).status, 404);
  assert.equal((await f.app.request("/api/tasks/stored/attachments/not-an-id", { headers })).status, 400);
  f.service.archive("stored"); f.service.archive("other");
  assert.equal((await f.app.request(path, { headers })).status, 200);
  f.db.setAttachmentLifecycle(ref.id, null, Date.now());
  const expired = await f.app.request(path, { headers });
  assert.equal(expired.status, 410);
  assert.equal(expired.headers.get("cache-control"), "no-store");
  assert.equal((await f.app.request(path)).status, 401);
  f.service.deleteRepo("r");
  assert.equal((await f.app.request(path, { headers })).status, 404);
  assert.equal(f.db.attachmentIds().size, 0);
});


test("attachment storage failure rolls back task creation", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  await f.service.init();
  writeFileSync(join(f.dir, "state/attachments"), "not a directory");
  assert.throws(() => f.service.createTask({ repoId: "r", agent: "codex", prompt: "Keep my image",
    images: [{ mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==" }] }));
  assert.deepEqual(f.db.listTasks(), []);
  assert.deepEqual(f.service.listTasks(), []);
  assert.equal(f.db.attachmentIds().size, 0);
});

test("pins persist, broadcast, keep stable order and clear on archive without activity changes", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "pin-repo", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["pin-a", "pin-b"]) f.db.insertTask({ taskId, repoId: "pin-repo", agent: "codex", prompt: "Keep prompt", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 2, lastActivityAt: 3 });
  await f.service.init();
  const now = Date.now();
  f.db.createSession("pin-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=pin-session`, "content-type": "application/json" };
  const pin = (input: unknown, id = "pin-a", requestHeaders = headers) => f.app.request(`/api/tasks/${id}/pin`, { method: "PATCH", headers: requestHeaders, body: JSON.stringify(input) });
  assert.equal((await pin({ pinned: true }, "pin-a", { ...headers, cookie: "" })).status, 401);
  assert.equal((await pin({ pinned: true }, "pin-a", { ...headers, origin: "https://other.example" } as typeof headers)).status, 403);
  for (const input of [{}, { pinned: null }, { pinned: 1 }, { pinned: "false" }]) assert.equal((await pin(input)).status, 400);
  assert.equal((await pin({ pinned: true }, "missing")).status, 404);
  let broadcasts = 0;
  f.hub.onTasks(() => broadcasts++);
  const before = structuredClone(f.service.getTask("pin-a"));
  assert.equal((await pin({ pinned: true })).status, 200);
  const first = f.service.getTask("pin-a").pinnedAt!;
  assert(first >= now);
  assert.equal((await pin({ pinned: true })).status, 200);
  assert.equal(broadcasts, 1, "repeat pins are idempotent");
  assert.deepEqual(f.service.getTask("pin-a"), { ...before, pinnedAt: first, updatedAt: f.service.getTask("pin-a").updatedAt });
  await pin({ pinned: true }, "pin-b");
  assert(f.service.getTask("pin-b").pinnedAt! > first);
  f.service.rename("pin-a", "Renamed pin");
  f.db.touchTask("pin-a", Date.now());
  assert.equal(f.service.getTask("pin-a").pinnedAt, first);
  const reopened = new Db(f.db.path);
  try { assert.equal(reopened.getTask("pin-a")!.pinnedAt, first); }
  finally { reopened.close(); }
  assert.equal(f.db.eventCursor("pin-a"), 0);
  await pin({ pinned: false });
  assert.equal(f.service.getTask("pin-a").pinnedAt, undefined);
  await pin({ pinned: true });
  assert(f.service.getTask("pin-a").pinnedAt! > f.service.getTask("pin-b").pinnedAt!);
  const archived = f.service.archive("pin-a");
  assert.equal(archived.pinnedAt, undefined);
  assert.equal(f.db.getTask("pin-a")!.pinnedAt, undefined);
  assert.equal((await pin({ pinned: true })).status, 409);
  assert.equal((await pin({ pinned: false })).status, 200);
});

test("creation request IDs reconcile a lost response without another task or turn", async t => {
  let turns = 0;
  let finishTurn!: () => void;
  const profiles: Array<string | undefined> = [];
  // Exercise the real admission path with a fake provider boundary.
  const backend: RunnerBackend = {
    listLive: async () => [],
    agentRunner: agent => ({ agent, start(args, emit) {
      profiles.push(args.providerHome);
      turns++;
      return { done: new Promise<void>(resolve => {
        finishTurn = () => {
          emit({ taskId: args.taskId, sessionId: "test-session", kind: "result", payload: { is_error: false } });
          resolve();
        };
      }), steer: () => false, interrupt: () => false,
        approve: () => false, answer: () => false, cancel() {} };
    } }),
  };
  const f = fixture(t, false, {}, backend);
  f.db.insertRepo({ id: "creation-repo", name: "Example", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  const directory = mkdtempSync(join(f.dir, "login-"));
  f.service.accountProfiles = new LocalAccountProfiles(f.dir);
  f.service.changeAccount({ action: "add", agent: "codex", name: "Work", directory });
  const work = f.service.listAccounts().accounts.find(a => a.name === "Work")!;
  const input = { repoId: "creation-repo", accountId: work.id, agent: "codex", prompt: "First message", clientRequestId: "65ae4e67-cea2-4b86-a7ed-f4b2b654c620" };
  const post = (body: unknown) => f.app.request("/api/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await post({ ...input, accountId: undefined })).status, 400);
  assert.equal((await post({ ...input, agent: "claude" })).status, 400);
  f.service.changeAccount({ action: "default", repoId: input.repoId, agent: "codex", id: work.id });
  const responses = await Promise.all([post(input), post(input)]);
  const first = (await responses[0].json()).task;
  const repeated = (await responses[1].json()).task;
  assert.equal(responses[0].status, 201); assert.equal(responses[1].status, 201);
  assert.equal(first.sessionControl.home, directory);
  assert.deepEqual(profiles, [directory]);
  f.service.changeAccount({ action: "edit", id: work.id, name: "Team", enabled: false });
  assert.equal((await post({ ...input, clientRequestId: undefined, accountId: undefined })).status, 400);
  assert.equal((await post({ ...input, accountId: "local-codex" })).status, 400);
  assert.equal(f.db.getTask(first.taskId)?.sessionControl?.home, directory);
  assert.equal(first.taskId, `t_${input.clientRequestId}`); assert.equal(repeated.taskId, first.taskId);
  assert.equal(turns, 1); assert.equal(f.db.listTasks().length, 1);
  assert.equal((await f.app.request(`/api/tasks/${first.taskId}`)).status, 200);
  const history = f.service.taskHistory(first.taskId);
  const dispatch = history.events.filter(row => row.event.kind === "status" && (row.event.payload as { subtype?: string })?.subtype === "dispatch");
  assert.equal(dispatch.length, 1);
  assert.equal((dispatch[0].event.payload as { messageId?: string }).messageId, input.clientRequestId);
  assert.equal((await post({ ...input, prompt: "Different message" })).status, 400);
  assert.equal((await post({ ...input, clientRequestId: "../invalid" })).status, 400);
  assert.equal(turns, 1);
  // Reconciliation uses durable task storage, not only the live service cache.
  finishTurn();
  await new Promise<void>(resolve => setImmediate(resolve));
  (f.service as unknown as { cache: Map<string, unknown> }).cache.clear();
  assert.equal((await post(input)).status, 201); assert.equal(turns, 1);
  f.service.followup(first.taskId, "Continue");
  assert.deepEqual(profiles, [directory, directory]);
});

test("Space base branch updates validate refs, persist, and affect only subsequent isolated worktrees", async t => {
  const f = fixture(t);
  const { execFileSync } = await import("node:child_process");
  const git = (...args: string[]) => execFileSync("git", ["-C", f.dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-b", "main");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--allow-empty", "-m", "main");
  const main = git("rev-parse", "HEAD");
  git("switch", "-c", "develop");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--allow-empty", "-m", "develop");
  const develop = git("rev-parse", "HEAD");
  const now = Date.now(); f.db.createSession("base-ref-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=base-ref-session`, "content-type": "application/json" };
  const created = await f.app.request("/api/repos", { method: "POST", headers, body: JSON.stringify({ path: f.dir, defaultBaseRef: "main" }) });
  assert.equal(created.status, 201);
  const { repo } = await created.json();
  const worktrees = new WorktreeManager();
  const before = worktrees.create(repo, "before");
  const patch = (defaultBaseRef: string) => f.app.request(`/api/repos/${repo.id}`, { method: "PATCH", headers, body: JSON.stringify({ defaultBaseRef }) });
  assert.equal((await f.app.request(`/api/repos/${repo.id}`, { method: "PATCH", body: JSON.stringify({ defaultBaseRef: "develop" }) })).status, 401);
  for (const ref of ["", "missing", "--help"]) assert.equal((await patch(ref)).status, 400);
  assert.equal(f.db.getRepo(repo.id)?.defaultBaseRef, "main");
  assert.equal((await patch("develop")).status, 200);
  const saved = f.db.getRepo(repo.id)!;
  assert.equal(saved.defaultBaseRef, "develop");
  assert.equal((await f.service.createRepo({ path: f.dir, defaultBaseRef: "main" })).defaultBaseRef, "develop", "registration never overwrites a saved choice");
  // A reserved Task can recover its prepared worktree after a stop before SQLite commit.
  assert.deepEqual(worktrees.create(saved, "before", true), before);
  const after = worktrees.create(saved, "after");
  assert.equal(execFileSync("git", ["-C", before.path, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), main);
  assert.equal(execFileSync("git", ["-C", after.path, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), develop);
  assert.equal(git("branch", "--show-current"), "develop");
  worktrees.remove(saved, before); worktrees.remove(saved, after);
  f.db.insertRepo({ id: "folder", name: "folder", path: join(f.dir, "folder"), vcs: "none", defaultBaseRef: "", createdAt: now });
  assert.equal((await f.app.request("/api/repos/folder", { method: "PATCH", headers, body: JSON.stringify({ defaultBaseRef: "main" }) })).status, 400);
});

test("concurrent automatic registrations deduplicate after asynchronous Git discovery", async t => {
  const f = fixture(t, false);
  const { execFileSync } = await import("node:child_process");
  execFileSync("git", ["-C", f.dir, "init", "-b", "main"], { stdio: "ignore" });
  const changes: import("@palmagent/shared").SseReadChangeFrame[] = [];
  f.hub.onReadChange(change => changes.push(change));
  const [first, second] = await Promise.all([f.service.createRepo({ path: f.dir }), f.service.createRepo({ path: f.dir })]);
  assert.deepEqual(first, second);
  assert.equal(f.db.listRepos().length, 1);
  assert.deepEqual(await f.service.createRepo({ path: f.dir, defaultBaseRef: "missing" }), first);
  assert.deepEqual(changes, [{ type: "read-change", repos: true }]);
});


test("video playback authenticates ranges, supports seeking, and rejects invalid ranges", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "video", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const bytes = readFileSync(new URL("../../../web/tests/fixtures/blue-video.webm", import.meta.url));
  const image = { mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==" };
  const [ref] = f.service.attachments.save("video", [{ mediaType: "video/webm", data: bytes.toString("base64"), video: { duration: 4, frames: [{ timestamp: 0, image }] } }])!;
  const path = `/api/tasks/video/attachments/${ref.id}`;
  assert.equal((await f.app.request(path, { headers: { Range: "bytes=0-9" } })).status, 401);
  f.db.createSession("video-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=video-session` };
  for (const [range, start, end] of [["bytes=0-9", 0, 9], ["bytes=10-", 10, bytes.length - 1], ["bytes=-10", bytes.length - 10, bytes.length - 1], ["bytes=0-9999", 0, bytes.length - 1]] as const) {
    const response = await f.app.request(path, { headers: { ...headers, Range: range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-range"), `bytes ${start}-${end}/${bytes.length}`);
    assert.equal(response.headers.get("content-type"), "video/webm");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(start, end + 1));
  }
  for (const range of ["bytes=9999-", "bytes=9-0", "bytes=-0", "bytes=-", "bytes=0-2,4-6", "garbage"]) {
    const response = await f.app.request(path, { headers: { ...headers, Range: range } });
    assert.equal(response.status, 416); assert.equal(response.headers.get("content-range"), `bytes */${bytes.length}`);
  }
  const full = await f.app.request(path, { headers });
  assert.equal(full.status, 200); assert.equal(full.headers.get("accept-ranges"), "bytes");
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);
  assert.equal((await f.app.request(path, { headers: { ...headers, Range: "bytes=0-9", "If-Range": "stale" } })).status, 200);
});


test("agent management reads are inert; updates require sign-in and validated provider/version", async t => {
  const calls: string[] = [];
  const status = { agent: "codex" as const, version: "0.156.1", latestVersion: "0.156.2", installation: "native" as const,
    compatible: true, latestCompatible: true, releaseState: "ready" as const, checkedAt: 1, update: { state: "idle" as const } };
  const agentInstallations = { observe: () => () => {}, list: async () => [status], update: async (agent: string, version: string) => { calls.push(`${agent}:${version}`); return status; } };
  const f = fixture(t, true, { agentInstallations });
  const now = Date.now(); f.db.createSession("agent-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=agent-session`, "content-type": "application/json" };
  const read = await f.app.request("/api/agents", { headers });
  assert.equal(read.status, 200); assert.equal(read.headers.get("cache-control"), "no-store");
  assert.equal((await read.json()).canUpdate, true); assert.deepEqual(calls, []);
  const body = JSON.stringify({ expectedVersion: "0.156.1" });
  assert.equal((await f.app.request("/api/agents/codex/update", { method: "POST", body })).status, 401);
  assert.equal((await f.app.request("/api/agents/other/update", { method: "POST", headers, body })).status, 400);
  assert.equal((await f.app.request("/api/agents/codex/update", { method: "POST", headers, body: JSON.stringify({ expectedVersion: "0.156.1", command: "anything" }) })).status, 400);
  assert.equal((await f.app.request("/api/agents/codex/update", { method: "POST", headers, body })).status, 202);
  assert.deepEqual(calls, ["codex:0.156.1"]);
  const dev = fixture(t, false, { agentInstallations });
  assert.equal((await dev.app.request("/api/agents/codex/update", { method: "POST", body })).status, 403);
  assert.deepEqual(calls, ["codex:0.156.1"]);
});

test("usage preserves accounting, authentication and asynchronous reader failures", async t => {
  let fail = false, reads = 0;
  const reader: TaskUsageReader = { async usageByAgent() {
    reads++;
    if (fail) throw new ApplicationError("service_unavailable", "Task usage is temporarily unavailable");
    return f.db.usageByAgent();
  } };
  const f = fixture(t, true, {}, undefined, reader);
  f.db.insertRepo({ id: "usage-repo", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const agent of ["claude", "codex"] as const) f.db.insertTask({ taskId: agent, repoId: "usage-repo", agent, prompt: "fixture", permission: agent === "codex" ? "read-only" : "plan", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  f.db.insertEvent("claude", "result", { total_cost_usd: 0, usage: { input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 0 } }, 1);
  f.db.insertEvent("codex", "result", { usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 } }, 1);
  const [claude, codex] = await f.service.usage();
  assert.equal(claude.inputTokens, 60); assert.equal(claude.cachedInputTokens, 20);
  assert.equal(claude.totalCostUsd, 0); assert.ok(claude.reported?.includes("totalCostUsd"));
  assert.ok(claude.reported?.includes("outputTokens")); assert.ok(!claude.reported?.includes("durationMs"));
  assert.equal(codex.inputTokens, 100); assert.equal(codex.cachedInputTokens, 80);
  assert.ok(!codex.reported?.includes("totalCostUsd"));
  const before = reads;
  assert.equal((await f.app.request("/api/usage")).status, 401);
  assert.equal(reads, before, "authentication runs before native reads");
  const now = Date.now(); f.db.createSession("usage-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=usage-session` };
  const response = await f.app.request("/api/usage", { headers });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { usage: [claude, codex] });
  fail = true;
  const unavailable = await f.app.request("/api/usage", { headers });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: "Task usage is temporarily unavailable", code: "service_unavailable" });
});

test("context compaction requires authentication and a bounded request without provider arguments", async t => {
  const f = fixture(t);
  const request = { requestId: "11111111-1111-4111-8111-111111111111", expectedRevision: 0 };
  const now = Date.now(); f.db.createSession("compact-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=compact-session`, "content-type": "application/json" };
  let calls = 0;
  f.service.compact = (id, input) => {
    calls++; assert.equal(id, "task"); assert.deepEqual(input, request);
    return { taskId: "task" } as ReturnType<typeof f.service.getTask>;
  };
  assert.equal((await f.app.request("/api/tasks/task/compact", { method: "POST", body: JSON.stringify(request) })).status, 401);
  for (const input of [{}, { ...request, requestId: "invalid" }, { ...request, expectedRevision: -1 }, { ...request, providerHome: "/tmp/other" }]) {
    assert.equal((await f.app.request("/api/tasks/task/compact", { method: "POST", headers, body: JSON.stringify(input) })).status, 400);
  }
  assert.equal(calls, 0);
  assert.equal((await f.app.request("/api/tasks/task/compact", { method: "POST", headers, body: JSON.stringify(request) })).status, 202);
  assert.equal(calls, 1);
});

test("resource streams use authenticated scopes and unsubscribe when clients disconnect", async t => {
  const scopes: string[] = [];
  let active = 0;
  const subscribe = (scope: string) => {
    scopes.push(scope); active++;
    return () => { active--; };
  };
  const f = fixture(t, true, { agentInstallations: {
    list: async () => [], update: async () => { throw new Error("unused"); }, observe: () => subscribe("installations"),
  } });
  f.service.observeProviderAccountLimits = agent => subscribe(agent);
  const now = Date.now(); f.db.createSession("stream-session", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=stream-session` };
  for (const path of ["/api/agents/stream"]) {
    assert.equal((await f.app.request(path)).status, 401);
    const controller = new AbortController();
    const response = await f.app.request(path, { headers, signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    const reader = response.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /read-change/);
    assert.equal(active, 3);
    controller.abort(); await reader.cancel();
    assert.equal(active, 0);
  }
  assert.deepEqual(scopes, ["installations", "claude", "codex"]);
  assert.equal((await f.app.request("/api/stream?task=missing", { headers })).status, 404);
});

test("task streams carry account changes and release the provider subscription when the task disappears", async t => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "limits-repo", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "limits-task", repoId: "limits-repo", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  let active = 0;
  let changed = () => {};
  f.service.observeAccountLimits = (id, listener) => {
    changed = listener;
    assert.equal(id, "limits-task"); active++;
    return () => { active--; };
  };
  const abort = new AbortController();
  const response = await f.app.request("/api/stream?task=limits-task", { signal: abort.signal });
  const reader = response.body!.getReader();
  await reader.read();
  assert.match(new TextDecoder().decode((await reader.read()).value), /"taskLimits":"limits-task"/);
  assert.equal(active, 1);
  changed();
  assert.match(new TextDecoder().decode((await reader.read()).value), /"taskLimits":"limits-task"/);
  f.hub.emitTasks([]);
  assert.match(new TextDecoder().decode((await reader.read()).value), /read-change/);
  assert.equal(active, 0);
  abort.abort(); await reader.cancel();
  f.hub.emitTasks(f.service.listTasks());
  assert.equal(active, 0, "the task listener is also removed on disconnect");
});

test("general file downloads require task access and force inert binary responses", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "files", repoId: "r", agent: "codex", prompt: "fixture", worktreePath: f.dir,
    permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  const bytes = Buffer.from("<script>document.cookie</script>");
  const [ref] = f.service.attachments.save("files", [{ mediaType: "application/octet-stream", data: bytes.toString("base64"), file: { name: "report.html" } }])!;
  const path = `/api/tasks/files/attachments/${ref.id}`;
  assert.equal((await f.app.request(path)).status, 401);
  f.db.createSession("file-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=file-session` };
  const response = await f.app.request(path, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/octet-stream");
  assert.equal(response.headers.get("content-disposition"), "attachment");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal((await f.app.request(`/api/tasks/other/attachments/${ref.id}`, { headers })).status, 404);
});


test("Trace HTTP queries separate summaries, selected output and execution records", async t => {
  let reads = 0, fail = false;
  const transcriptReader: TaskTranscriptReader = {
    async conversationPage(id, before) { return f.db.conversationPage(id, before); },
    async conversationChanges(id, after, through, afterKey) { return f.db.conversationChanges(id, after, through, afterKey); },
    async conversationSteps(id, key, after) {
      reads++;
      assert.equal(observer.prepare("SELECT 1 FROM conversation_dirty WHERE task_id = ?").get(id), undefined);
      if (fail) throw new ApplicationError("service_unavailable", "Task transcript is temporarily unavailable");
      return f.db.conversationSteps(id, key, after);
    },
  };
  const f = fixture(t, true, {}, undefined, undefined, undefined, transcriptReader);
  const observer = new Database(f.db.path, { readonly: true }); t.after(() => observer.close());
  const now = Date.now(); f.db.createSession("steps-session", now, now + 60_000);
  const request = (path: string) => f.app.request(path, { headers: { cookie: `${f.settings.cookieName}=steps-session` } });
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "t", repoId: "r", agent: "codex", prompt: "fixture", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  f.db.insertEvent("t", "tool_call", { id: "a", name: "bash", command: "check" }, 1);
  f.db.insertEvent("t", "tool_result", { tool_use_id: "a", output: "Selected output", exit_code: 0 }, 2);
  f.db.insertEvent("t", "status", { subtype: "context_compacted" }, 3);
  assert.equal((await f.app.request("/api/tasks/t/history/steps?key=1")).status, 401);
  assert.equal((await request("/api/tasks/missing/history/steps?key=1")).status, 404);
  for (const range of ["key=0", "key=1&after=-1", "key=9007199254740992"]) {
    assert.equal((await request(`/api/tasks/t/history/steps?${range}`)).status, 400);
  }
  assert.equal(reads, 0, "authenticate and validate before native reads");
  const summaries = await request("/api/tasks/t/history/steps?key=1");
  assert.equal(summaries.status, 200); assert.equal(summaries.headers.get("cache-control"), "no-store");
  const steps = await summaries.json() as import("@palmagent/shared").ConversationSteps;
  assert.equal(steps.steps.length, 1); assert.equal(steps.steps[0].title, "check");
  assert.doesNotMatch(JSON.stringify(steps), /Selected output/);
  assert.equal(reads, 1); assert.ok(!("members" in steps.steps[0]));
  const missing = await request("/api/tasks/t/history/steps?key=9999");
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "Conversation item is no longer available.", code: "not_found" });
  const details = await request("/api/tasks/t/history/step-details?key=1&step=1");
  assert.equal(details.status, 200); assert.match(await details.text(), /Selected output/);
  const records = await request("/api/tasks/t/history/records");
  assert.equal(records.status, 200); assert.match(await records.text(), /context_compacted/);
  for (const path of ["steps?key=-1", "step-details?key=1&step=0", "records?before=-1", "record-content?key=1&version=bad&offset=0"]) {
    assert.equal((await request(`/api/tasks/t/history/${path}`)).status, 400);
  }
  assert.equal((await request("/api/tasks/missing/history/records")).status, 404);
  fail = true;
  const failed = await request("/api/tasks/t/history/steps?key=1");
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "Task transcript is temporarily unavailable", code: "service_unavailable" });
});


test("performance sharing is authenticated, rejects cross-origin writes, and applies the saved choice", async t => {
  let enabled = true, writes = 0;
  const telemetry = { recordClient: () => assert.fail("unauthenticated device report"),
    status: () => ({ enabled, pendingDisclosure: writes === 0, available: true }),
    change: (value: boolean) => { enabled = value; writes++; return telemetry.status(); } };
  const f = fixture(t, true, { telemetry });
  const path = "/api/settings/telemetry";
  const change = { method: "PATCH", body: JSON.stringify({ enabled: false }) };
  assert.equal((await f.app.request(path)).status, 401);
  assert.equal((await f.app.request(path, change)).status, 401);
  assert.equal((await f.app.request(path + "/client", { method: "POST" })).status, 401);
  f.db.createSession("telemetry-session", Date.now(), Date.now() + 60000);
  const headers = { cookie: `${f.settings.cookieName}=telemetry-session`, "content-type": "application/json" };
  assert.equal((await f.app.request(path, { ...change, headers: { ...headers, origin: "https://other.example" } })).status, 403);
  assert.equal(writes, 0);
  assert.equal((await f.app.request(path, { ...change, headers })).status, 200);
  assert.deepEqual(await (await f.app.request(path, { headers })).json(), { enabled: false, pendingDisclosure: false, available: true });
});


test("binary uploads retain task-scoped storage and idempotent queued delivery", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "r", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "binary", repoId: "r", agent: "codex", prompt: "fixture", worktreePath: f.dir,
    permission: "read-only", status: "running", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  await f.service.init();
  // Keep the queue pending without starting a provider process.
  f.service.getTask("binary").status = "running";
  f.db.createSession("binary-session", Date.now(), Date.now() + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=binary-session` };
  const bytes = new Uint8Array([0, 255, 128, 1]);
  const upload = () => {
    const body = new FormData();
    body.set("request", JSON.stringify({ mode: "queue", text: "Inspect", expectedRunId: null,
      clientMessageId: "11111111-1111-4111-8111-111111111111",
      images: [{ mediaType: "application/octet-stream", data: "", binary: true, file: { name: "notes.bin" } }] }));
    body.set("attachment-0", new Blob([bytes]), "notes.bin");
    return body;
  };
  const path = "/api/tasks/binary/messages";
  assert.equal((await f.app.request(path, { method: "POST", body: upload() })).status, 401);
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await f.app.request(path, { method: "POST", headers, body: upload() });
    assert.equal(response.status, 202);
    const queue = await response.json();
    assert.equal(queue.messages.length, 1);
    assert.equal(queue.messages[0].images, undefined);
    const ref = queue.messages[0].attachments[0];
    const downloaded = await f.app.request(`/api/tasks/binary/attachments/${ref.id}`, { headers });
    assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()), bytes);
  }
  assert.equal(f.db.attachmentIds().size, 1);
});

test("104 MiB HTTP upload reaches the shared Codex provider as readable bytes exactly once", async t => {
  const f = fixture(t), bytes = Buffer.alloc(104 * 1024 * 1024, 0x93);
  const digest = (input: Uint8Array) => createHash("sha256").update(input).digest("hex");
  const expectedDigest = digest(bytes);
  let providerPath = "";
  const native = await sharedCodexServer(t, { onInput(params) {
    assert.equal(params.input.length, 1, "general files must not become provider images");
    assert.ok(JSON.stringify(params).length < 2048, "provider RPC carries paths, not file bytes");
    providerPath = JSON.parse(params.input[0].text.split("\n\n").find((line: string) => line.startsWith("File attachment ")).replace(/^.* bytes\): /, ""));
    assert.equal(digest(readFileSync(providerPath)), expectedDigest, "the provider can read the exact uploaded bytes before acknowledging");
  } });
  native.thread.status = { type: "idle" }; native.thread.turns = [];
  f.service.sharedSessions = native.connector;
  f.db.insertRepo({ id: "r", name: "fixture", path: native.target.cwd, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  f.db.insertTask({ taskId: "shared-file", repoId: "r", agent: "codex", prompt: "fixture", worktreePath: native.target.cwd,
    sessionId: native.target.sessionId, permission: "managed", status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    sessionControl: { owner: "shared", home: native.target.home, transcript: "", cursor: 0, prefixHash: "", sharedSocket: join(native.target.home, "fixture.sock") } });
  const settle = async (check: () => boolean) => {
    for (let n = 0; n < 200 && !check(); n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), "shared-session state did not settle");
  };
  try {
    await f.service.init();
    await settle(() => f.service.getTask("shared-file").sessionControl?.connection === "connected");
    const server = createServer(getRequestListener(f.app.fetch));
    await new Promise<void>(resolve => server.listen(0, "localhost", resolve)); f.closeListener(server);
    const address = server.address(); assert.ok(address && typeof address === "object");
    const base = `http://localhost:${address.port}`;
    f.db.createSession("shared-file-auth", Date.now(), Date.now() + 60_000);
    const headers = { origin: f.settings.authOrigin, cookie: `${f.settings.cookieName}=shared-file-auth` };
    const blob = new Blob([bytes]);
    const upload = () => {
      const body = new FormData();
      body.set("request", JSON.stringify({ mode: "send", text: "Inspect the file", expectedRunId: null,
        clientMessageId: "11111111-1111-4111-8111-111111111111",
        images: [{ mediaType: "application/octet-stream", data: "", binary: true, file: { name: "fixture.bin" } }] }));
      body.set("attachment-0", blob, "fixture.bin"); return body;
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(base + "/api/tasks/shared-file/messages", { method: "POST", headers, body: upload() });
      assert.equal(response.status, 202);
      const queue = await response.json();
      assert.ok(queue.messages.length <= 1, "delivered messages may already have left the pending queue");
      await settle(() => f.service.messages.state("shared-file").messages[0]?.status === "delivered");
      assert.equal(f.service.messages.state("shared-file").messages[0].attachments?.[0].size, bytes.length);
    }
    assert.equal(native.requests.filter(row => ["turn/start", "turn/steer"].includes(row.method)).length, 1);
    assert.equal(f.db.attachmentIds().size, 1);
    f.service.beginShutdown();
    assert.equal(digest(readFileSync(providerPath)), expectedDigest, "web shutdown must not delete a native session's files");
  } finally { f.service.beginShutdown(); }
});

test("authentication writes require the configured origin, including missing and sibling origins", async t => {
  const f = fixture(t), now = Date.now();
  f.db.createSession("owner", now, now + 60000);
  for (const origin of ["", "null", "http://localhost", "https://sibling.example", "https://localhost.attacker.example"]) {
    for (const path of ["/api/auth/login/options", "/api/auth/register/options", "/api/auth/enroll-token", "/api/auth/logout", "/api/auth/logout-all", "/api/tasks"]) {
      const response = await f.app.request(path, { method: "POST", headers: { origin, host: new URL(origin.startsWith("http") ? origin : "https://localhost").host, cookie: `${f.settings.cookieName}=owner`, "content-type": "text/plain" }, body: "{}" });
      assert.equal(response.status, 403, `${origin} ${path}`);
    }
  }
  assert.equal(f.auth.sessionValid("owner"), true);
  assert.equal((await f.app.request("/api/auth/login/options", { method: "POST" })).status, 200);
  assert.equal((await f.app.request("/api/auth/enroll-token", { method: "POST", headers: { cookie: `${f.settings.cookieName}=owner` }, body: '{"authorization":"invalid"}' })).status, 400);
});

test("logout closes existing SSE connections and prevents delivery of later task events", async t => {
  const f = fixture(t), now = Date.now();
  f.db.createSession("owner", now, now + 60000);
  const headers = { cookie: `${f.settings.cookieName}=owner` };
  const response = await f.app.request("/api/stream", { headers });
  const reader = response.body!.getReader();
  await reader.read();
  const next = reader.read();
  await f.app.request("/api/auth/logout", { method: "POST", headers });
  f.hub.emitEvent({ id: 1, seq: 1, event: { taskId: "fixture", agent: "codex", kind: "assistant_text", payload: { text: "AFTER_REVOCATION" }, ts: Date.now() } });
  assert.equal((await next).done, true);
  assert.equal((await f.app.request("/api/tasks", { headers })).status, 401);
});

test("idle task and resource SSE connections close on session expiry", { timeout: 10000 }, async t => {
  const f = fixture(t), now = Date.now();
  f.db.createSession("owner", now, now + 60000);
  for (const path of ["/api/stream", "/api/agents/stream"]) {
    const response = await f.app.request(path, { headers: { cookie: `${f.settings.cookieName}=owner` } });
    const reader = response.body!.getReader(); await reader.read();
    const pending = reader.read();
    await new Promise(resolve => setImmediate(resolve));
    f.db.refreshSession("owner", Date.now() - 1);
    const result = await pending;
    assert.equal(result.done, true);
    f.db.refreshSession("owner", Date.now() + 60000);
  }
});

test("the served shell prevents framing and restricts scripts to this origin", async t => {
  for (const enabled of [true, false]) {
    const f = fixture(t, enabled);
    mkdirSync(f.settings.staticDir, { recursive: true });
    writeFileSync(join(f.settings.staticDir, "index.html"), "<!doctype html><title>Fixture</title>");
    // Headers also protect unavailable shells and authentication-disabled development.
    const response = await f.app.request("/");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.match(response.headers.get("content-security-policy")!, /script-src 'self';/);
    assert.match(response.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  }
});

test("manual pin moves are atomic, persistent, idempotent and use current pin membership", async t => {
  const f = fixture(t);
  f.db.insertRepo({ id: "pins", name: "fixture", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  for (const taskId of ["a", "b", "c", "d"]) f.db.insertTask({ taskId, repoId: "pins", agent: "codex", prompt: "Keep prompt", permission: "read-only", status: "idle", interrupted: false, createdAt: 1, updatedAt: 2, lastActivityAt: 3 });
  await f.service.init();
  const now = Date.now();
  f.db.createSession("move-pins", now, now + 60_000);
  const headers = { cookie: `${f.settings.cookieName}=move-pins`, "content-type": "application/json" };
  const move = (id: string, input: unknown, requestHeaders = headers) => f.app.request(`/api/tasks/${id}/pin-position`, { method: "PATCH", headers: requestHeaders, body: JSON.stringify(input) });
  const input = { targetId: "a", placement: "before" };
  assert.equal((await move("c", input, { ...headers, cookie: "" })).status, 401);
  assert.equal((await move("c", input, { ...headers, origin: "https://other.example" } as typeof headers)).status, 403);
  for (const invalid of [{}, { targetId: "a" }, { targetId: "", placement: "before" }, { targetId: "a", placement: "up" }]) {
    assert.equal((await move("c", invalid)).status, 400);
  }
  assert.equal((await move("c", input)).status, 409);
  assert.equal((await move("missing", input)).status, 404);
  assert.equal((await move("a", { targetId: "missing", placement: "after" })).status, 404);
  for (const id of ["a", "b", "c"]) f.service.pin(id, true);
  const before = f.service.listTasks().map(task => structuredClone(task));
  const order = () => f.service.listTasks().filter(t => t.pinnedAt !== undefined).sort((a, b) => a.pinnedAt! - b.pinnedAt!).map(t => t.taskId);
  let broadcasts = 0;
  f.hub.onTasks(() => broadcasts++);
  assert.equal((await move("c", input)).status, 200);
  assert.deepEqual(order(), ["c", "a", "b"]);
  assert.equal(broadcasts, 1);
  assert.equal((await move("c", input)).status, 200);
  assert.equal((await move("c", { targetId: "c", placement: "after" })).status, 200);
  assert.equal(broadcasts, 1, "repeating a move does not change metadata");
  for (const task of f.service.listTasks()) {
    const original = before.find(t => t.taskId === task.taskId)!;
    assert.deepEqual(task, { ...original, pinnedAt: task.pinnedAt, updatedAt: task.updatedAt });
    assert.equal(f.db.eventCursor(task.taskId), 0);
    assert.equal(f.db.getTask(task.taskId)!.lastActivityAt, 3);
  }
  const reopened = new Db(f.db.path);
  try { assert.deepEqual(reopened.listTasks().filter(t => t.pinnedAt !== undefined).sort((a, b) => a.pinnedAt! - b.pinnedAt!).map(t => t.taskId), ["c", "a", "b"]); }
  finally { reopened.close(); }
  f.service.pin("d", true);
  assert.deepEqual(order(), ["c", "a", "b", "d"], "new pins append after manual ordering");
  await move("c", { targetId: "b", placement: "after" });
  assert.deepEqual(order(), ["a", "b", "c", "d"], "relative move preserves a concurrently added pin");
  f.service.pin("b", false);
  assert.equal((await move("c", { targetId: "b", placement: "before" })).status, 409);
  assert.deepEqual(order(), ["a", "c", "d"]);
  f.service.archive("c");
  assert.equal((await move("c", input)).status, 409);
});

test("Antigravity Tasks route approvals to the waiting ACP turn and resume their original session", { timeout: 15_000 }, async t => {
  const f = fixture(t, false);
  const peer = new URL("../support/acp-peer.mjs", import.meta.url);
  writeFileSync(join(f.dir, "agy"), `#!${process.execPath}\nimport(${JSON.stringify(peer.href)});\n`, { mode: 0o700 });
  const previous = { PATH: process.env.PATH, PROBE_CONTROL: process.env.PROBE_CONTROL };
  process.env.PATH = f.dir + ":" + previous.PATH;
  process.env.PROBE_CONTROL = f.dir;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const repo = await f.service.createRepo({ path: f.dir });
  const post = (path: string, body: unknown) => f.app.request(path, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const created = await post("/api/tasks", { repoId: repo.id, agent: "antigravity", prompt: "Start" });
  assert.equal(created.status, 201);
  const { task } = await created.json();
  const wait = async (status: string) => {
    while (f.service.getTask(task.taskId).status !== status) {
      t.signal.throwIfAborted();
      assert.notEqual(f.service.getTask(task.taskId).status, "failed");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const path = "/api/tasks/" + task.taskId;
  const answerPermission = async (decision: "approve" | "deny") => {
    await wait("awaiting_approval");
    const { requestId } = f.service.getTask(task.taskId).pendingApproval!;
    assert.equal((await post(path + "/approve", { requestId, decision })).status, 200);
    await wait("idle");
  };
  await answerPermission("approve");
  assert.equal((await post(path + "/followup", { prompt: "Run without prompting", permission: "dangerously-skip-permissions" })).status, 202);
  await wait("idle");
  assert.equal((await post(path + "/followup", { prompt: "Ask again", permission: "cli-default" })).status, 202);
  await answerPermission("deny");
  const records = readFileSync(join(f.dir, "acp.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(records.filter(row => row.method?.startsWith("session/")).map(row => row.method),
    ["session/new", "session/prompt", "session/resume", "session/prompt", "session/resume", "session/prompt"]);
  assert(!records.some(row => row.mode === "dangerously-skip-permissions"), "Bypass is a process flag");
  assert.equal(records.find(row => row.method === "session/resume").sessionId, f.service.getTask(task.taskId).sessionId);
  assert.deepEqual(records.filter(row => row.pid && !row.method).map(row => row.decision), ["once", "deny"]);
});

test("Pinky uses the first supported browser language and shares later changes with background and legacy conversations", async t => {
  const f = fixture(t, false, { withPinky: true });
  const service = f.pinky!.service;
  await service.init();
  const path = "/api/pinky/language";
  const get = (language?: string) => f.app.request(path, { headers: language ? { "accept-language": language } : {} });
  const put = (language: string) => f.app.request(path, { method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ language }) });

  assert.deepEqual(await (await get()).json(), { language: "en" });
  assert.equal(service.pinkyLanguage(), undefined, "a headerless client leaves browser detection available");
  const opened = await f.app.request("/api/pinky/home", { method: "POST",
    headers: { "accept-language": "en;q=0.4, ja-JP, ko-KR;q=0.9", "content-type": "application/json" },
    body: JSON.stringify({ agent: "codex" }) });
  assert.equal(opened.status, 200);
  const { task } = await opened.json();
  const greeting = service.taskHistory(task.taskId).events.find(({ event }) => event.kind === "assistant_text")?.event;
  assert.ok(greeting?.kind === "assistant_text" && /[가-힣]/.test(greeting.payload.text), "home uses the language before its first message");

  assert.deepEqual(await (await get("en-US")).json(), { language: "ko" });
  assert.equal((await put("fr")).status, 400);
  assert.deepEqual(await (await put("en")).json(), { language: "en" });
  assert.deepEqual(await (await get("ko-KR")).json(), { language: "en" });
  assert.equal(f.service.pinkyLanguage(), "en", "legacy threads read the same preference");
  const restarted = new Db(join(f.dir, "pinky", "threads.sqlite"));
  try { assert.equal(restarted.rememberedReplyLanguage(), "en"); }
  finally { restarted.close(); }
  assert.equal(f.db.getPinkyLanguage(), undefined, "the preference is owned by Pinky");

  // Pre-memory versions stored manual selection and browser detection in the same row.
  const legacyPath = join(f.dir, "legacy-language.sqlite");
  const legacy = new Database(legacyPath);
  legacy.exec("CREATE TABLE pinky_preferences(id INTEGER PRIMARY KEY, language TEXT); INSERT INTO pinky_preferences VALUES (1, 'ko')");
  legacy.close();
  const upgraded = new Db(legacyPath);
  try {
    assert.equal(upgraded.rememberedReplyLanguage(), "ko");
    upgraded.rememberReplyLanguage(null, 1, "test-room", 1);
  } finally { upgraded.close(); }
  const reopened = new Db(legacyPath);
  try { assert.equal(reopened.rememberedReplyLanguage(), undefined, "forget survives reopening a migrated database"); }
  finally { reopened.close(); }

  const other = fixture(t, false, { withPinky: true });
  await other.pinky!.service.init();
  for (const header of ["fr-CA, ko;q=0", "ko-KR"]) {
    const response = await other.app.request(path, { headers: { "accept-language": header } });
    assert.deepEqual(await response.json(), { language: "en" }, "the first browser's English fallback persists");
  }
});

test("Pinky delivers conversation and message reminders independently across reload, rescheduling and cancellation", async t => {
  const f = fixture(t, false);
  f.db.insertRepo({ id: "project", name: "Project", path: f.dir, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  const task = { taskId: "thread", repoId: "project", agent: "codex" as const, prompt: "Compare the results",
    origin: "pinky" as const, status: "idle" as const, interrupted: false, permission: "read-only", createdAt: 1, updatedAt: 1, lastActivityAt: 1 };
  f.db.insertTask(task);
  f.db.insertTask({ ...task, taskId: "ordinary", origin: undefined });
  await f.service.init();
  assert.deepEqual(f.service.listTasks().map(task => task.taskId), ["ordinary"]);
  assert.deepEqual(f.service.listPinkyThreads().map(task => task.taskId), ["thread"]);
  const write = (id: string, at: number | null, replyToKey?: number) => f.app.request("/api/tasks/" + id + "/pinky-reminder", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ at, endpoint: "device", replyToKey }),
  });
  const due = Date.now() + 3600_000;
  assert.equal((await write("ordinary", due)).status, 409);
  assert.equal((await write("thread", Number.MAX_SAFE_INTEGER)).status, 400);
  const subjects = ["Review the draft", "Send the notes"];
  const sources = f.db.appendAgentEvents("thread", subjects.map((text, i) => ({
    taskId: "thread", agent: task.agent, ts: i + 2, kind: "assistant_text", payload: { text, phase: "final", messageId: "source-" + i },
  }))).map(({ seq }, i) => ({ key: seq, role: "assistant", text: subjects[i] }));
  assert.equal((await write("thread", due, 999)).status, 400);
  assert.equal((await write("thread", due)).status, 200);
  assert.equal((await write("thread", due + 1)).status, 200);
  for (const source of sources) assert.equal((await write("thread", due, source.key)).status, 200);
  const reloaded = new Db(f.db.path);
  try {
    assert.deepEqual(reloaded.getTask("thread")?.pinkyReminders, [
      { at: due, replyTo: sources[0] }, { at: due, replyTo: sources[1] }, { at: due + 1 },
    ]);
  } finally { reloaded.close(); }
  assert.equal((await write("thread", null, sources[1].key)).status, 200);
  assert.equal((await write("thread", due + 1, sources[0].key)).status, 200);
  const pushed = t.mock.method(f.push, "notify", () => {});
  f.service.deliverPinkyReminders(due);
  assert.equal(pushed.mock.callCount(), 0);
  // The event and deduplication key survive an interruption before the timer is acknowledged.
  const interrupted = t.mock.method(f.db, "acknowledgePinkyReminder", () => { throw new Error("interrupted after posting"); });
  assert.throws(() => f.service.deliverPinkyReminders(due + 1), /interrupted after posting/);
  interrupted.mock.restore();
  f.service.deliverPinkyReminders(due + 1);
  f.service.deliverPinkyReminders(due + 2);
  assert.deepEqual(pushed.mock.calls.map(call => call.arguments), [
    [{ title: "Pinky reminder", body: task.prompt, taskId: "thread", url: "/#/pinky/thread" }, "device"],
    [{ title: "Pinky reminder", body: subjects[0], taskId: "thread", url: "/#/pinky/thread" }, "device"],
  ]);
  const notes = f.service.taskHistory("thread").events.map(row => row.event).filter(event =>
    event.kind === "assistant_text" && event.payload.messageId?.startsWith("pinky-note:reminder:"));
  assert.deepEqual(notes.map(note => note.kind === "assistant_text" && note.payload.replyTo), [undefined, sources[0]]);
  assert.equal(f.service.getTask("thread").pinkyReminders, undefined);
  assert.equal(f.service.getTask("thread").pinkyReminderAt, undefined);
  assert.equal((await write("thread", due)).status, 200);
  assert.equal((await write("thread", null)).status, 200);
  assert.deepEqual(f.db.duePinkyReminders(due), []);
});

test("Pinky Brain groups outstanding decisions into bounded check-ins and remembers covered tasks after restart", async t => {
  const f = fixture(t, false);
  const waiting = (taskId: string, status: "awaiting_input" | "awaiting_approval", activity: number): TaskState => ({
    taskId, repoId: "project-" + taskId, status, title: "Review " + taskId, agent: "codex" as const, prompt: "",
    interrupted: false, permission: "read-only", createdAt: 1, updatedAt: activity, lastActivityAt: activity,
  });
  const projects: TaskState[] = [];
  t.mock.method(f.service, "pinkyProjects", () => projects);
  const open = async () => {
    const resources = new ResourceScope();
    const { service, memory } = createPinkyConversations(f.dir, f.service, resources, new ProcessSupervisor(1), new InProcessBackend(), new WorktreeManager(), f.push);
    await service.init();
    return { service, memory, resources };
  };
  const select: typeof import("../../src/composition/pinky-brain.js").cliBrain = () => ({
    async think({ event }) {
      assert.equal(event.type, "wakeup");
      const { projects } = JSON.parse(event.reason.split("\n").at(-1)!);
      return { type: "tool_call", name: "project_insight", args: { project: 0, message: "함께 확인할까요?",
        related: projects.length >= 3 ? [1, 2] : [] } };
    },
  });
  const first = await open();
  const enable = { type: "enable", brain: "chat", home: { agent: "codex" } } as const;
  first.memory.configure(enable);
  const home = first.service.openPinkyHome({ agent: "codex" });
  const messages = (service: TaskService) => service.taskHistory(home.taskId).events.flatMap(({ event }) =>
    event.kind === "assistant_text" ? [event.payload.text] : []);
  const now = Date.now() + 3_600_000;
  try {
    // A populated room stays quiet immediately after a conversation, even with waiting work.
    projects.push(waiting("first", "awaiting_input", 1));
    await first.memory.tick(home.lastActivityAt + 60_000, select);
    assert.equal(messages(first.service).length, 1);
    const old = new Db(join(f.dir, "pinky", "threads.sqlite"));
    const legacy = "pinky-note:awaiting_input:first";
    try {
      old.importSessionEvents(home, [{ taskId: home.taskId, agent: "codex", kind: "assistant_text", ts: now - 3_600_000,
        payload: { text: "Review first is waiting for your input.", messageId: legacy, phase: "final" } }], [legacy]);
    } finally { old.close(); }
    first.service.setPinkyLanguage("ko");
    projects[0].status = "awaiting_approval";
    projects.push(waiting("a", "awaiting_approval", 4), waiting("b", "awaiting_input", 3),
      waiting("c", "awaiting_input", 2), waiting("d", "awaiting_approval", 1));
    projects[1].pendingApproval = { requestId: "initial", tool: "tool" };
    projects[2].title = undefined;
    projects[2].prompt = "Do not use this prompt as the link label";
    await first.memory.tick(now, select);
    await first.memory.tick(now + 1, select);
    const notes = messages(first.service);
    assert.equal(notes.length, 3);
    assert.deepEqual([...notes[2].matchAll(/\]\(\/#\/task\/([^)]*)\)/g)].map(match => match[1]), ["a", "b", "c"]);
    assert.match(notes[2], /^함께 확인할까요/);
    assert.match(notes[2], /승인 필요/);
    assert.match(notes[2], /답변 필요/);
    assert.ok(notes[2].includes("[작업 열기](/#/task/b)"));
    assert.ok(!notes[2].includes(projects[2].prompt));
    first.memory.configure({ type: "disable" });
  } finally { await first.resources.close(); }
  const reopened = await open();
  try {
    await reopened.memory.tick(now + 3_600_000, select);
    assert.equal(messages(reopened.service).length, 3, "paused check-ins stay paused after restart");
    assert.equal(reopened.memory.configure({ ...enable, migrate: true }).enabled, false);
    reopened.memory.configure(enable);
    await reopened.memory.tick(now + 2 * 3_600_000, select);
    const notes = messages(reopened.service);
    assert.equal(notes.length, 4);
    assert.match(notes[3], /\(\/#\/task\/d\)/);
    projects[1].pendingApproval = { requestId: "next", tool: "tool" };
    await reopened.memory.tick(now + 3 * 3_600_000, select);
    await reopened.memory.tick(now + 4 * 3_600_000, select);
    const updated = messages(reopened.service);
    assert.equal(updated.length, 5);
    assert.match(updated[4], /\(\/#\/task\/a\)/);
  } finally { await reopened.resources.close(); }
});

test("a chat reminder survives command replay before and after it fires without starting a provider", async t => {
  const f = fixture(t, false, { withPinky: true }, { listLive: async () => [], agentRunner: () => { throw new Error("Unexpected provider turn"); } });
  const service = f.pinky!.service;
  await service.init();
  const request = { clientRequestId: "62a33fcc-2d80-440c-a4fb-72d286560fed", agent: "claude",
    prompt: "/리마인드 30분 후 초안 확인", pinkyReminder: { at: Date.now() + 1_800_000, locale: "ko", topic: "초안 확인", timeZone: "Asia/Seoul" } };
  service.setPinkyLanguage("en");
  const create = () => f.app.request("/api/pinky/threads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) });
  const response = await create();
  assert.equal(response.status, 201);
  const { task } = await response.json();
  assert.equal(task.status, "idle");
  assert.equal(f.db.getTask(task.taskId), undefined);
  assert.equal((await create()).status, 201);
  const at = request.pinkyReminder.at;
  const history = () => service.taskHistory(task.taskId).events.map(row => row.event);
  const initial = history();
  assert.deepEqual(initial.map(event => event.kind), ["status", "assistant_text"]);
  assert.deepEqual(initial[0].payload, { subtype: "dispatch", messageId: "pinky-remind:" + request.clientRequestId,
    text: request.prompt, authoredText: true });
  assert.ok(initial[1].kind === "assistant_text");
  assert.match(initial[1].payload.text, /I’ll remind you on/);
  const when = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", hour: "numeric",
    minute: "2-digit", timeZone: "Asia/Seoul", timeZoneName: "short" }).format(at);
  assert.ok(initial[1].payload.text.includes(when));
  assert.equal(initial[1].payload.replyTo, undefined);
  const replay = (overrides: object = {}) => f.app.request("/api/pinky/threads/" + task.taskId + "/pinky-reminder-command", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientMessageId: request.clientRequestId,
      ...request.pinkyReminder, text: request.prompt, ...overrides }) });
  assert.equal((await replay({ clientMessageId: "690b8d49-4b52-4d72-8e08-542427f1e137", replyToKey: 999 })).status, 400);
  assert.equal((await replay({ topic: "Different subject" })).status, 409);
  service.setPinkyLanguage("ko");
  service.deliverPinkyReminders(at);
  assert.equal((await replay()).status, 200);
  assert.equal(service.getTask(task.taskId).pinkyReminders, undefined);
  const delivered = history().slice(initial.length);
  assert.equal(delivered.length, 1);
  assert.ok(delivered[0].kind === "assistant_text");
  assert.match(delivered[0].payload.text, /초안 확인/);
  assert.deepEqual(delivered[0].payload.replyTo, task.pinkyReminders[0].replyTo);
  const push = t.mock.method(f.push, "notify", () => {});
  service.setPinkyReminder(task.taskId, at + 1, "device", task.pinkyReminders[0].replyTo.key);
  service.deliverPinkyReminders(at + 1);
  const last = history().at(-1);
  assert.ok(last?.kind === "assistant_text");
  assert.match(last.payload.text, /다시 보려고 하셨던 메시지/);
  assert.deepEqual(last.payload.replyTo, task.pinkyReminders[0].replyTo);
  assert.deepEqual(push.mock.calls.map(call => call.arguments), [
    [{ title: "Pinky 리마인더", body: request.prompt, taskId: task.taskId, url: "/#/pinky/" + task.taskId }, "device"],
  ]);
  const reply = await replay({ clientMessageId: crypto.randomUUID(), replyToKey: task.pinkyReminders[0].replyTo.key });
  assert.equal(reply.status, 200);
  const confirmation = history().at(-1);
  assert.ok(confirmation?.kind === "assistant_text");
  assert.deepEqual(confirmation.payload.replyTo, (await reply.json()).task.pinkyReminders[0].replyTo);
});

async function pinkyToolFixture(t: test.TestContext) {
  const launches = new Map<string, import("../../src/modules/agents/domain/execution.js").StartArgs>();
  const backend: RunnerBackend = { independent: true, listLive: async () => [], agentRunner: agent => ({ agent, start(args) {
    launches.set(args.taskId, args);
    return { done: new Promise<void>(() => {}), cancel() {}, steer: () => false, interrupt: () => false,
      approve: () => false, answer: () => false };
  } }) };
  const f = fixture(t, false, { withPinky: true }, backend);
  const pinky = f.pinky!.service;
  await pinky.init();
  f.closeListener(await startSessionControl(f.dir, f.service, undefined, undefined, undefined, () => pinky));
  pinky.setPinkyLanguage("ko", true); // initial browser, before any user preference
  const room = (prompt: string) => {
    const task = pinky.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt });
    const launch = launches.get(task.taskId)!;
    const { language, requestKey } = launch.pinkyTool!.brain!;
    return { id: task.taskId, language, run: launch.pinkyTool!.runId, key: requestKey, launch };
  };
  return { f, pinky, room };
}

test("Pinky consolidates grounded memories across rooms and a retry cannot restore a forgotten note", async t => {
  const { f, pinky, room } = await pinkyToolFixture(t);
  const memory = f.pinky!.memory;
  const enable = { type: "enable", brain: "chat", home: { agent: "codex" } } as const;
  memory.configure(enable);
  const first = room("Prefer short changelogs");
  const note = { kind: "preference" as const, topic: "Release summaries", space: null, text: "Keep changelogs concise." };
  const change = { note, evidence: "short changelogs", replace: [] };
  const output: string[] = [];
  await startBrain("codex", first.launch, event => {
    if (event.kind === "assistant_text") output.push(event.payload.text);
  }, () => ({
    async think({ observations, memory }) {
      if (!observations.length) return { type: "tool_call", name: "update_memory", args: change };
      return { type: "reply", message: observations[0].result + memory.join(" ") };
    },
  })).done;
  assert.match(output[0], /Saved.*Keep changelogs concise/);
  const next = room("For version announcements use two bullets");
  let prior = "";
  await startBrain("codex", next.launch, () => {}, () => ({
    async think({ memory }) { prior = memory.join(" "); return { type: "reply", message: "OK" }; },
  })).done;
  assert.match(prior, /Keep changelogs concise/);
  const old = memory.read().notes[0];
  const correction = { note: { ...note, topic: "Release format", text: "Use two bullets." }, replace: [old.id],
    evidence: "two bullets", requestKey: next.key, callId: "correction" };
  assert.throws(() => pinky.updatePinkyMemory(next.id, next.run, { ...correction, evidence: "from quoted text" }));
  assert.throws(() => pinky.updatePinkyMemory(next.id, first.run, correction));
  pinky.updatePinkyMemory(next.id, next.run, correction);
  const read = await f.app.request("/api/pinky/memory");
  assert.equal(read.headers.get("cache-control"), "no-store");
  const { notes } = await read.json();
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, "Use two bullets.");
  const write = (body: object) => f.app.request("/api/pinky/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await write({ type: "memory", enabled: false })).status, 400, "an old client cannot pause memory");
  assert.equal(memory.read().enabled, true);
  assert.equal((await write({ type: "forget", id: notes[0].id })).status, 200);
  pinky.updatePinkyMemory(next.id, next.run, correction);
  assert.deepEqual(memory.read().notes, []);
  const other = room("Prefer short changelogs");
  memory.configure({ type: "disable" });
  assert.equal(memory.read().enabled, false);
  pinky.updatePinkyMemory(other.id, other.run, { ...change, requestKey: other.key, callId: "disabled" });
  assert.deepEqual(memory.read().notes, []);
  memory.configure(enable);
  pinky.updatePinkyMemory(other.id, other.run, { ...change, requestKey: other.key, callId: "late" });
  assert.deepEqual(memory.read().notes, [], "reactivation cannot revive an earlier write");
});

test("Pinky activation enables grounded reviews, durable rechecks and cancellation without a second switch", async t => {
  const f = fixture(t, false, { withPinky: true });
  const { service, memory } = f.pinky!;
  const push = t.mock.method(f.push, "notify", () => {});
  await service.init();
  const home = service.openPinkyHome({ agent: "claude" });
  const now = home.lastActivityAt + 3_600_001;
  const project: TaskState = { ...home, origin: undefined, taskId: "sample", repoId: "repo", title: "Calendar tests" };
  const projects = [project];
  t.mock.method(f.service, "pinkyProjects", () => projects);
  t.mock.method(f.service, "listRepos", () => [{ id: "repo", name: "Planner", path: f.dir, defaultBaseRef: "", createdAt: 0, vcs: "none" as const }]);
  const jobs = new PinkyJobs(join(f.dir, "pinky", "jobs.sqlite"));
  const quote = "Date tests use UTC.";
  try {
    jobs.enqueue(home.taskId, "example", { agent: "codex", assignment: "Check dates", request: "Check dates",
      cwd: f.dir, brain: { provider: "codex", home: f.dir, requestKey: 1, history: [], index: "" } });
    jobs.claim("example");
    jobs.settle(readReport("example", quote, false, "succeeded", true), now);
    jobs.delivered("example", quote, 1);
  } finally { jobs.close(); }
  const profiles: string[] = [];
  const select: typeof import("../../src/composition/pinky-brain.js").cliBrain = profile => ({
    async think(context) {
      profiles.push(profile.provider + "/" + context.tools.map(t => t.name));
      return { type: "tool_call", name: "project_insight", args: { project: 0, message: "Check midnight boundaries.",
        finding: { topic: "Timezone", outcome: 0, quote, replace: [] } } };
    },
  });
  await memory.tick(now, select);
  assert.deepEqual(profiles, [], "no review while the assistant has never been enabled");
  const configure = async (body: object) => {
    const result = await f.app.request("/api/pinky/preference", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(result.status, 200);
    return result.json();
  };
  assert.deepEqual(await configure({ type: "enable", migrate: true, brain: "chat", home: { agent: "codex" } }), { enabled: true });
  assert.equal(service.pinkyHome()!.agent, "claude", "migration leaves existing rooms alone");
  await configure({ type: "brain", brain: "codex" });
  await Promise.all([memory.tick(now, select), memory.tick(now, select)]);
  assert.deepEqual(profiles, ["codex/project_insight"]);
  assert.equal(memory.read().notes[0].text, quote);
  assert.equal(push.mock.calls.length, 1);
  assert.equal((await pinkyAnswers(service, home.taskId)).at(-1)!.text, "Check midnight boundaries.\n\n[Calendar tests](/#/task/sample)");
  const hour = 3_600_000;
  await memory.tick(now + hour, select);
  assert.equal(profiles.length, 1, "unchanged inputs stay quiet");
  const other = { ...project, taskId: "other", title: "Other project", lastActivityAt: now + hour };
  projects.push(other);
  const until = now + 4 * hour;
  await memory.tick(now + hour, () => ({ async think() {
    return { type: "wait", until, reason: "Verify midnight" };
  } }));
  // Simulate an upgrade with an existing note and a paused legacy memory preference.
  const legacy = new Database(join(f.dir, "pinky", "memory.sqlite"));
  try { legacy.exec("UPDATE settings SET enabled=0 WHERE id=1"); } finally { legacy.close(); }
  const resources = new ResourceScope();
  try {
    const reopened = createPinkyConversations(f.dir, f.service, resources, new ProcessSupervisor(1), new InProcessBackend(), new WorktreeManager(), f.push);
    await reopened.service.init();
    assert.equal(reopened.memory.read().enabled, true);
    assert.equal(reopened.memory.read().notes[0].source, "worker");
    await reopened.memory.tick(until - 1, select);
    assert.equal(profiles.length, 1);
    const reasons: string[] = [];
    await reopened.memory.tick(until, () => ({ async think({ event }) {
      if (event.type === "wakeup") reasons.push(event.reason);
      return { type: "silent" };
    } }));
    assert.match(reasons[0], /Verify midnight/);
    await reopened.memory.tick(until + hour, select);
    assert.equal(profiles.length, 1, "a silent recheck is consumed once across updates");
    // An unrelated change reorders the snapshot. Prior suggestions must still refer to the same task.
    other.lastActivityAt = until + hour;
    let previous: unknown;
    await reopened.memory.tick(until + hour, () => ({ async think({ event }) {
      if (event.type === "wakeup") previous = JSON.parse(event.reason.split("\n").at(-1)!).previousSuggestions;
      return { type: "tool_call", name: "project_insight", args: { project: 1, message: "Check midnight boundaries." } };
    } }));
    assert.deepEqual(previous, [{ at: now, projects: [1], message: "Check midnight boundaries." }]);
    assert.equal(push.mock.calls.length, 1, "repeating an unchanged suggestion never pushes twice");
    assert.equal((await pinkyAnswers(reopened.service, home.taskId)).filter(note => note.text.includes("midnight boundaries")).length, 1);
    project.lastActivityAt = until + 2 * hour;
    let recalled: readonly string[] | undefined;
    await reopened.memory.tick(until + 2 * hour, () => ({ async think(context, signal) {
      recalled = context.memory;
      reopened.memory.configure({ type: "disable" });
      assert.equal(signal.aborted, true);
      return { type: "tool_call", name: "project_insight", args: { project: 0, message: "Stale suggestion" } };
    } }));
    assert.ok(recalled?.join(" ").includes(quote), "an old pause cannot silently suppress recall");
    assert.equal(reopened.memory.read().enabled, false);
    assert.equal(reopened.memory.read().notes[0].text, quote, "disabling Pinky preserves saved notes");
    assert.equal(push.mock.calls.length, 1);
    assert.equal(reopened.memory.preference().enabled, false);
    assert.equal((await pinkyAnswers(reopened.service, home.taskId)).some(note => note.text.includes("Stale suggestion")), false);
  } finally { await resources.close(); }
});

test("Pinky remembers a user's reply language across rooms and keeps a late tool retry from undoing a correction", async t => {
  const { f, pinky, room } = await pinkyToolFixture(t);
  const first = room("Please reply in English.");
  assert.equal(first.language, undefined);
  const save = (evidence: string) => controlRequest(f.dir, "/pinky/reply-language", {
    taskId: first.id, runId: first.run, input: { requestKey: first.key, language: "en", evidence },
  });
  await assert.rejects(save("from the project notes"));
  await save("reply in English");
  await save("reply in English");
  const next = room("앞으로 한국어로 답해줘");
  assert.equal(next.language, "en");
  const output: string[] = [];
  await startBrain("codex", next.launch, event => {
    if (event.kind === "assistant_text") output.push(event.payload.text);
  }, () => ({
    async think({ observations }) {
      if (!observations.length) return { type: "tool_call", name: "search_messages", args: { query: "English" } };
      return { type: "reply", message: observations[0].result };
    },
  })).done;
  const recalled = JSON.parse(output[0]);
  assert.equal(recalled[0].text, "Please reply in English.");
  assert.ok(!("room" in recalled[0]));
  assert.throws(() => pinky.recallPinkyMessages(next.id, first.run, { requestKey: next.key, query: "English" }));
  assert.throws(() => pinky.rememberPinkyLanguage(next.id, first.run, { requestKey: next.key, language: "ko", evidence: "한국어로 답해줘" }));
  pinky.rememberPinkyLanguage(next.id, next.run, { requestKey: next.key, language: "ko", evidence: "한국어로 답해줘" });
  const restarted = new Db(join(f.dir, "pinky", "threads.sqlite"));
  try { assert.equal(restarted.rememberedReplyLanguage(), "ko"); }
  finally { restarted.close(); }
  await assert.rejects(save("reply in English"));
  const clear = room("Forget my reply language.");
  assert.equal(clear.language, "ko");
  pinky.rememberPinkyLanguage(clear.id, clear.run, { requestKey: clear.key, language: null, evidence: "Forget my reply language" });
  assert.equal(room("안녕").language, undefined);
  await assert.rejects(save("reply in English"));
  assert.equal(f.db.rememberedReplyLanguage(), undefined);
});

async function pinkyAnswers(service: TaskService, id: string) {
  const page = await service.conversationPage(id);
  return page.transcript!.flatMap(row => row.type === "message" && row.item.kind === "assistant_text" ? [row.item] : []);
}

test("Pinky only acknowledges a model-selected background run and reports its outcome while another request starts", async t => {
  let finish!: (result: { is_error: boolean; result?: string }) => void;
  const backend: RunnerBackend = { listLive: async () => [], agentRunner: () => ({ agent: "codex", start(args, emit) {
    const done = new Promise<void>(resolve => { finish = result => {
      emit({ taskId: args.taskId, kind: "result", payload: result });
      resolve();
    }; });
    return { done, cancel() {}, steer: () => false, interrupt: () => false, approve: () => false, answer: () => false };
  } }) };
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture(t, false, { withPinky: true }, backend);
  const service = f.pinky!.service;
  await service.init();
  service.setPinkyLanguage("ko");
  const pushes = t.mock.method(f.push, "notify", () => {});
  const room = service.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt: "Review the draft" });
  const runId = service.getTask(room.taskId).messageQueue!.runId;
  const messages = () => pinkyAnswers(service, room.taskId);
  const acknowledgment = "초안을 검토하고 수정할 곳을 정리해서 알려드릴게요.";
  service.beginPinkyBackgroundWork(room.taskId, runId!, { message: acknowledgment });
  service.beginPinkyBackgroundWork(room.taskId, runId!, { message: acknowledgment });
  const [ack] = await messages();
  assert.equal((await messages()).length, 1);
  assert.equal(ack.text, acknowledgment);
  assert.equal(ack.replyTo, undefined);
  assert.equal(pushes.mock.callCount(), 0);

  service.submitMessage(room.taskId, { mode: "queue", expectedRunId: service.getTask(room.taskId).messageQueue!.runId, clientMessageId: crypto.randomUUID(), text: "Check the revision", replyToKey: service.eventCursor(room.taskId) });
  finish({ is_error: false, result: "The draft is ready." });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(service.getTask(room.taskId).status, "running");
  assert.deepEqual((await messages()).map(m => [m.text, m.replyTo?.key]), [[ack.text, undefined], ["The draft is ready.", undefined]]);
  assert.deepEqual(pushes.mock.calls.map(call => call.arguments[0]), [
    { title: "Pinky", tag: "pinky-run:" + runId, body: "요청하신 작업을 마쳤어요.", taskId: room.taskId, url: "/#/pinky/" + room.taskId },
  ]);

  assert.throws(() => service.beginPinkyBackgroundWork(room.taskId, runId!, { message: acknowledgment }));
  service.beginPinkyBackgroundWork(room.taskId, service.getTask(room.taskId).messageQueue!.runId!, { message: "수정본을 확인할게요." });
  finish({ is_error: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await messages()).at(-1)?.text, "요청하신 작업을 마치지 못했어요.");
  assert.equal((await messages()).at(-1)?.replyTo?.text, "Check the revision");
  assert.equal(pushes.mock.calls.at(-1)?.arguments[0]?.body, (await messages()).at(-1)?.text);

  const quick = service.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt: "How far did the review get?" });
  t.mock.timers.tick(120_000);
  assert.equal((await pinkyAnswers(service, quick.taskId)).length, 0);
  finish({ is_error: false, result: "The draft review is complete." });
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(5_000);
  const quickReplies = await pinkyAnswers(service, quick.taskId);
  assert.equal(quickReplies.length, 1);
  assert.equal(pushes.mock.callCount(), 2);
  assert.deepEqual(f.service.listTasks(), []);
});

test("Pinky renders confirmed selections only from the answering job's receipts", async t => {
  const [first, second, foreign] = ["蓝色-42", "oliva-9", "other-job-17"];
  const expected = [first, second, second];
  const result = "Export finished.";
  const cases = {
    duplicated: { choices: [first, ...expected] },
    echoed: { choices: expected, result: result + " " + first + " " + second },
    omitted: { choices: [first] },
    reordered: { choices: [second, first, second] },
    mixed: { choices: [...expected, foreign], warnings: ["Keep the backup."] },
    retained: { choices: [foreign] },
    staleField: { pinkyReport: 2, choices: [foreign], result: result + " " + first },
    unstructured: {},
    current: { pinkyReport: 2 },
  };
  const report = (id: keyof typeof cases) => id === "unstructured" ? result + " " + first
    : JSON.stringify({ pinkyReport: 1, status: "completed", result,
      unfinished: [], warnings: [], rollback: [], links: [], details: [], ...cases[id] });
  const backend: RunnerBackend = { listLive: async () => [], agentRunner: agent => ({ agent, start({ taskId }, emit) {
    const id = taskId.slice("pinky-worker-".length) as keyof typeof cases;
    emit({ taskId, kind: "result", payload: { is_error: false, result: report(id) } });
    return { done: Promise.resolve(), cancel() {}, steer: () => false, interrupt: () => false, approve: () => false, answer: () => false };
  } }) };
  const f = fixture(t, false, { withPinky: true }, backend);
  const { service, workers } = f.pinky!;
  await service.init();
  const { taskId: room } = service.openPinkyHome({ agent: "codex" });
  const jobs = new PinkyJobs(join(f.dir, "pinky", "jobs.sqlite"));
  f.cleanup.push(async () => jobs.close());
  const ask = (id: string) => service.deliverPinkyDecision(room, id, 1, "Choose a color");
  const answer = (id: string, value: string) => service.recordPinkyResponse(room, id, value, undefined, undefined, [value]);
  ask("other:2");
  answer("other:2", foreign);
  for (const id of Object.keys(cases)) {
    jobs.enqueue(room, id, { agent: "codex", assignment: "Export", request: "Export",
      cwd: f.dir, brain: { provider: "codex", home: f.dir, requestKey: 1, history: [], index: "" } });
    for (const n of [1, 2, 3]) ask(id + ":" + n);
    // Identical prompt text, reverse answer order, a replay, and a distinct repeat.
    answer(id + ":3", first);
    answer(id + ":2", second);
    answer(id + ":3", first);
    service.recordPinkyResponse(room, id + ":1", second, undefined,
      { kind: "question", options: [first, second], selected: [second] });
    answer(id + ":4", foreign); // No corresponding question.
  }
  // A pre-upgrade job can already have a rendered summary in the delivery queue.
  assert.ok(jobs.claim("retained"));
  const old = new Database(join(f.dir, "pinky", "jobs.sqlite"));
  old.prepare(`UPDATE jobs SET state='report',outcome='completed',summary=?,input=json_set(input,'$.report',?)
    WHERE id='retained'`).run(result + "\n\n**Selections**\n\n" + foreign, report("retained"));
  old.close();
  workers.drain();
  await t.waitFor(() => assert.ok(jobs.pending().every(job => job.state === "report")));
  workers.drain();
  await t.waitFor(() => assert.deepEqual(jobs.pending(), []));
  const messages = await pinkyAnswers(service, room);
  const path = "/api/pinky/results/" + room + "/mixed";
  const response = await f.app.request(path);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { report: workers.result(room, "mixed")!.original });
  const saved = workers.result(room, "mixed")!;
  assert.equal(service.deliverPinkyWorker(room, "mixed", 1, "Duplicate", ""), saved.messageKey);
  assert.equal((await pinkyAnswers(service, room)).length, messages.length);
  for (const id of Object.keys(cases)) {
    await t.test(id, () => {
      const replies = messages.filter(m => m.messageId === "pinky-note:worker:" + id);
      assert.equal(replies.length, 1);
      const [{ text }] = replies;
      assert.equal(replies[0].pinkyReport, undefined);
      const pinkyReport = workers.result(room, id)!.original;
      assert.deepEqual(text.match(/蓝色-42|oliva-9|other-job-17/g), expected);
      assert.ok(text.includes(expected.join("\n")));
      assert.doesNotMatch(text, /pinkyReport/);
      if (id === "unstructured") assert.doesNotMatch(text, /Export finished/);
      else assert.ok(text.includes(result) || pinkyReport?.includes(result));
      if (id === "current") assert.equal(pinkyReport, result);
      if (id === "echoed") assert.equal(pinkyReport, cases.echoed.result);
      if (id === "mixed") assert.ok(text.includes(cases.mixed.warnings[0]));
      assert.ok(!pinkyReport?.includes(foreign));
      const job = workers.activity(room).jobs.find(job => job.id === id);
      assert.ok(job);
      assert.equal(job.outcome, id === "unstructured" ? "unconfirmed" : "completed");
      assert.ok(!job.summary?.includes(foreign));
      assert.equal(workers.result(room, id)?.messageKey, replies[0].key);
    });
  }
});

test("Pinky Brain releases the room and reports a retained worker once after an update", async t => {
  const f = fixture(t, false);
  const directory = join(f.dir, "executions");
  const workspace = join(f.dir, "worker-workspace"), image = join(workspace, "preview.png");
  mkdirSync(workspace);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=", "base64");
  const report = join(workspace, "draft.pdf");
  const links = `![Preview](<${image}>) [Report](<${report}>)`;
  const result = JSON.stringify({ pinkyReport: 2, status: "completed", result: "Date fixed.",
    unfinished: [], warnings: [], rollback: [], links: [links], details: ["Two drafts compared."] });
  let resultHistory: readonly { role: string; text: string }[] = [];
  const pushes = t.mock.method(f.push, "notify", () => {});
  const open = async (release: string) => {
    const resources = new ResourceScope();
    const backend = new ExecutionBackend(directory, release, process.execPath, 2, () => {});
    const { service, workers } = createPinkyConversations(f.dir, f.service, resources, new ProcessSupervisor(2),
      backend, new WorktreeManager(), f.push, undefined, taskPreviews, undefined, undefined, goPinky, input => ({
      async think({ event, history }) {
        resultHistory = history;
        if (input.provider !== "codex" || event.type !== "worker_result") throw new Error("Unexpected event");
        // Cleanup can occur while Brain rewrites the result. The worker's image
        // must already belong to this room even though its cwd is elsewhere.
        rmSync(workspace, { recursive: true, force: true });
        return { type: "reply", message: "[]" };
      },
    }));
    await service.init();
    return { service, workers, backend, close: async () => { await resources.close(); backend.close(); } };
  };
  const initial = await open("release-one");
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const room = initial.service.createTask({ origin: "pinky", repoId: "pinky-global", agent: "claude",
    prompt: "Compare drafts", images: [{ mediaType: "application/octet-stream", data: "WA==", file: { name: "draft.txt" } }], pinkyDevice: { brain: "codex", timeZone: "UTC" } });
  const store = initial.backend.store;
  const run = store.latest(room.taskId)!;
  assert.ok(store.claim(run.id));
  assert.equal(run.args.pinkyTool?.brain?.provider, "codex");
  if (goPinky) initial.workers.start();
  await initial.workers.act(room.taskId, { type: "policy", review: true });
  let foreground: string | undefined;
  const host = goPinky && new ExecutionStore(directory);
  host?.attachJournal(goPinky!.binary, () => {}, goPinky!.failed, run.id);
  await startBrain(run.args.agent, { ...run.args, additionalDirectories: [workspace] }, event => store.append(run.id, event), () => ({
    async think({ observations }) {
      if (!observations.length) return { type: "tool_call", name: "work_status", args: {} };
      foreground = initial.workers.activity(room.taskId).foreground?.operation;
      return { type: "delegate", assignment: "Compare", acknowledgment: "I’ll check both drafts." };
    },
  }), host && (request => host.assistant(request))).done.finally(() => host?.close());
  assert.equal(foreground, "status");
  store.finish(run.id);
  for (let i = 0; i < 100 && room.status !== "idle"; i++) await new Promise(resolve => setTimeout(resolve, 20));
  initial.workers.drain();
  const home = initial.service.openPinkyHome({ agent: "codex" });
  assert.equal(initial.workers.activity(home.taskId).earlierDecisionRoom, room.taskId);
  const review = initial.workers.activity(room.taskId).jobs[0].prompts[0];
  assert.equal(review.kind, "review");
  assert.equal(store.list().length, 1);
  await initial.workers.act(room.taskId, { type: "permission", id: review.id, allow: true });
  if (goPinky) {
    // No explicit drain after approval. The committed job must wake the owner.
    await t.waitFor(() => assert.equal(store.list().length, 2), { timeout: 5000 });
  } else initial.workers.drain();
  assert.equal(initial.workers.activity(home.taskId).earlierDecisionRoom, undefined);
  const job = store.list().find(r => r.taskId.startsWith("pinky-worker-"))!;
  assert.equal(job.args.agent, "claude");
  assert.match(job.args.prompt, /"pinkyReport":2/);
  assert.doesNotMatch(job.args.prompt, /"choices":/);
  assert.equal(job.args.images?.[0]?.data, "WA==");
  assert.equal(job.args.permission, room.permission);
  assert.ok(store.claim(job.id));
  const advance = async (workers: typeof initial.workers) => {
    for (let i = 0; i < 4; i++) { workers.drain(); await tick(); }
  };
  await advance(initial.workers);
  store.append(job.id, { taskId: job.taskId, kind: "tool_call", payload: { id: "a", name: "Read", input: { path: "draft.txt" } } });
  store.append(job.id, { taskId: job.taskId, kind: "tool_call", payload: { id: "b", name: "Bash", input: { command: "gh pr view 123" } } });
  await advance(initial.workers);
  const snapshot = initial.workers.activity(room.taskId);
  assert.equal(snapshot.foreground, undefined);
  assert.equal(snapshot.jobs[0].operation, "github");
  assert.ok(!JSON.stringify(snapshot).includes("gh pr view"));
  store.append(job.id, { taskId: job.taskId, kind: "tool_result", payload: { tool_use_id: "b" } });
  await advance(initial.workers);
  assert.equal(initial.workers.activity(room.taskId).jobs[0].operation, "read");
  store.append(job.id, { taskId: job.taskId, kind: "question",
    payload: { requestId: "async:ask", questions: [{ id: "choice", question: "Which draft?", options: [{label: "A"}, {label: "B"}] }] } });
  await advance(initial.workers);
  const question = initial.workers.activity(room.taskId).jobs[0].prompts[0];
  assert.equal(question.kind, "question");
  await initial.close();
  assert.equal(room.status, "idle");

  const next = await open("between");
  try {
    await advance(next.workers);
    const current = next.workers.activity(room.taskId).jobs[0];
    assert.deepEqual(current.prompts, [question]);
    assert.equal(current.operation, undefined);
    await assert.rejects(next.workers.act(room.taskId, { type: "permission", id: question.id, allow: true }));
    const log = next.backend.store;
    assert.throws(() => next.service.archive(room.taskId), /Pinky Activity/);
    log.append(job.id, {taskId: job.taskId, kind: "question",
      payload: {requestId: "other", questions: [{question: "Another decision?", options: []}]}});
    await advance(next.workers);
    assert.equal(next.workers.activity(room.taskId).jobs[0].prompts.length, 2);
    const submit = () => next.workers.act(room.taskId, { type: "answer", id: question.id,
      answers: [{ question: "", selected: ["B"] }] });
    const sent = submit();
    await assert.rejects(submit());
    const [command] = log.pending(job.id);
    assert.equal(next.workers.activity(room.taskId).jobs[0].deliveries?.[0].state, "accepted");
    assert.deepEqual(command.body, {kind: "answer", answer: { requestId: "async:ask",
      answers: [{question: "Which draft?", questionId: "choice", selected: ["B"]}] }});
    log.settle(job.id, command.id, "delivered");
    await sent;
    await assert.rejects(submit());
    log.append(job.id, {taskId: job.taskId, kind: "status", payload: {subtype: "input_resolved", requestId: "other"}});
    log.append(job.id, { taskId: job.taskId, kind: "approval_request",
      payload: { requestId: "write", tool: "Edit", input: { path: "draft" } } });
    await advance(next.workers);
    const permission = next.workers.activity(room.taskId).jobs[0].prompts[0];
    assert.equal(permission.kind, "permission");
    const denied = next.workers.act(room.taskId, { type: "permission", id: permission.id, allow: false });
    const [decision] = log.pending(job.id);
    assert.deepEqual(decision.body, {kind: "approve", requestId: "write", decision: "deny"});
    log.settle(job.id, decision.id, "delivered");
    await denied;
    const work = next.workers.activity(room.taskId).jobs[0];
    assert.equal(work.state, "running");
    assert.deepEqual(work.deliveries?.map(d => [d.kind, d.state]), [["permission", "confirmed"], ["answer", "confirmed"]]);
    assert.deepEqual(work.prompts, []);
    assert.equal(next.workers.activity(room.taskId).jobs[0].operation, "read");
  } finally { await next.close(); }

  const journal = new ExecutionStore(directory);
  try {
    writeFileSync(image, png);
    writeFileSync(report, "draft");
    journal.append(job.id, { taskId: job.taskId, kind: "result", payload: { is_error: false, result } });
    journal.finish(job.id);
  } finally { journal.close(); }

  const replacement = await open("release-two");
  try {
    for (let i = 0; i < 3; i++) { replacement.workers.drain(); await tick(); }
    const messages = await pinkyAnswers(replacement.service, room.taskId);
    const page = await replacement.service.conversationPage(room.taskId);
    const receipts = page.transcript!.flatMap(row => {
      if (row.type !== "message" || row.item.kind !== "status") return [];
      const { pinkyChoice } = row.item.event.payload as { pinkyChoice?: unknown };
      return pinkyChoice ? [pinkyChoice] : [];
    });
    assert.deepEqual(receipts, [{ kind: "review", allow: true },
      { kind: "question", options: ["A", "B"], selected: ["B"] },
      { kind: "permission", allow: false, turn: false }]);
    assert.equal(messages.length, 6);
    assert.equal(messages[3].text, "Another decision?");
    assert.equal(messages[0].text, "I’ll check both drafts.");
    assert.equal(messages[2].text, "Which draft?");
    assert.equal(messages[2].replyTo?.text, room.prompt);
    assert.deepEqual(resultHistory.slice(-3), [
      { role: "user", text: room.prompt },
      { role: "assistant", text: "Which draft?" },
      { role: "user", text: "B" },
    ]);
    const delivered = messages.at(-1)!;
    assert.match(delivered.text, /\nB\n/);
    assert.ok(delivered.text.includes(links));
    assert.ok(!delivered.text.includes("Two drafts compared."));
    const saved = replacement.workers.result(room.taskId, run.id)!;
    assert.equal(delivered.pinkyReport, undefined);
    assert.equal(saved.messageKey, delivered.key);
    assert.equal(saved.delivery, "delivered");
    assert.ok(saved.original.includes("Date fixed."));
    assert.ok(saved.original.includes(links));
    assert.ok(saved.original.endsWith("Two drafts compared."));
    assert.equal(messages.at(-1)?.replyTo?.text, room.prompt);
    assert.equal(existsSync(image), false);
    const reply = [...page.transcript!].reverse().find(row => row.type === "message" && row.item.kind === "assistant_text");
    assert.ok(reply?.type === "message");
    assert.deepEqual((await replacement.service.readTaskImage(room.taskId, image, reply.item.key)).bytes, png);
    const info = await replacement.service.inspectTaskFile(room.taskId, report, reply.item.key);
    const download = await replacement.service.downloadTaskFile(room.taskId, report, info.revision, reply.item.key);
    assert.equal(await new Response(download.body).text(), "draft");
    await assert.rejects(replacement.service.inspectTaskFile(room.taskId, report), /unavailable/);
    await assert.rejects(replacement.service.readTaskImage(room.taskId, image), /unavailable/);
    await assert.rejects(replacement.service.readTaskImage(room.taskId, image, reply.item.key + 1), /unavailable/);
    assert.equal(pushes.mock.callCount(), 5);
    assert.equal(replacement.backend.store.list().length, 2);
    assert.equal(replacement.backend.eraseWorkerOutput(job.id, "different"), false);
    assert.equal(replacement.backend.eraseWorkerOutput(job.id, run.id), true);
    assert.doesNotMatch(JSON.stringify(replacement.backend.store.events(job.id, 0)), /pinkyReport/);
    assert.deepEqual(replacement.workers.result(room.taskId, run.id), saved);
    let read = "";
    await startBrain(run.args.agent, { ...run.args, prompt: "Read", pinkyTool: { ...run.args.pinkyTool!, runId: crypto.randomUUID() } },
      () => {}, () => ({ async think({ observations }) {
        if (!observations.length) return { type: "tool_call", name: "read_result", args: { jobId: run.id } };
        read = JSON.parse(observations[0].result).report;
        return { type: "reply", message: "Read" };
      } })).done;
    assert.equal(read, saved.original);
    assert.deepEqual(f.service.listTasks(), []);
  } finally { await replacement.close(); }
});

test("Pinky journals its model decision and final answer while the application is offline", async t => {
  const f = fixture(t, false);
  const directory = join(f.dir, "executions");
  const pushes = t.mock.method(f.push, "notify", () => {});
  const open = async (release: string) => {
    const resources = new ResourceScope();
    const backend = new ExecutionBackend(directory, release, process.execPath, 1, () => {});
    const { service } = createPinkyConversations(f.dir, f.service, resources, new ProcessSupervisor(1), backend, new WorktreeManager(), f.push,
      undefined, undefined, undefined, undefined, goPinky);
    await service.init();
    return { service, backend, close: async () => { await resources.close(); backend.close(); } };
  };
  const initial = await open("release-one");
  const room = initial.service.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt: "Review the two drafts" });
  const run = initial.backend.store.latest(room.taskId)!;
  assert.ok(initial.backend.store.claim(run.id));
  await initial.close();

  const message = "I’ll compare both drafts and send you the recommended edits.";
  const journal = new ExecutionStore(directory, !!goPinky);
  if (goPinky) journal.attachJournal(goPinky.binary, () => {}, () => assert.fail("journal disconnected"), run.id);
  const decide = () => journal.recordPinkyBackground(room.taskId, run.id, message);
  try {
    assert.deepEqual(decide(), { recorded: true });
    assert.deepEqual(decide(), { recorded: true });
    assert.throws(() => journal.recordPinkyBackground("another-room", run.id, message));
    journal.append(run.id, { taskId: room.taskId, kind: "result", payload: { is_error: false, result: "The second draft fixes the missing date." } });
    journal.finish(run.id);
    assert.throws(decide);
  } finally { journal.close(); }

  const replacement = await open("release-two");
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(replacement.service.getTask(room.taskId).status, "idle");
    assert.deepEqual((await pinkyAnswers(replacement.service, room.taskId)).map(m => [m.text, m.replyTo?.text]), [
      [message, undefined], ["The second draft fixes the missing date.", undefined],
    ]);
    assert.equal(pushes.mock.callCount(), 1);
    assert.equal(replacement.backend.store.latest(room.taskId)!.release, "release-one");
    assert.deepEqual(f.service.listTasks(), []);
  } finally { await replacement.close(); }
});

test("Pinky recovers an acknowledged run without repeating its promise or reporting a lost run as finished", async t => {
  const f = fixture(t, false);
  const pushes = t.mock.method(f.push, "notify", () => {});
  let live: string[] = [];
  let finish!: () => void;
  const backend: RunnerBackend = { listLive: async () => live, agentRunner: () => ({ agent: "codex", start(args, emit) {
    const done = new Promise<void>(resolve => { finish = () => {
      emit({ taskId: args.taskId, kind: "result", payload: { is_error: false } }, 1);
      resolve();
    }; });
    return { done, cancel() {}, steer: () => false, interrupt: () => false, approve: () => false, answer: () => false };
  } }) };
  const open = async () => {
    const resources = new ResourceScope();
    const { service } = createPinkyConversations(f.dir, f.service, resources, new ProcessSupervisor(1), backend, new WorktreeManager(), f.push,
      undefined, undefined, undefined, undefined, goPinky);
    await service.init();
    return { service, resources };
  };
  let owner = await open();
  try {
    const room = owner.service.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt: "Review the draft" });
    const notes = async () => (await pinkyAnswers(owner.service, room.taskId)).map(item => item.text);
    owner.service.beginPinkyBackgroundWork(room.taskId, owner.service.getTask(room.taskId).messageQueue!.runId!, { message: "I’ll review the draft and report back." });
    assert.equal((await notes()).length, 1);
    await owner.resources.close();
    live = [room.taskId];
    owner = await open();
    assert.equal((await notes()).length, 1);
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await notes()).length, 2);
    assert.match((await notes())[1], /before I could confirm/);
    owner.service.submitMessage(room.taskId, { mode: "send", expectedRunId: null, clientMessageId: crypto.randomUUID(), text: "Review the next draft" });
    owner.service.beginPinkyBackgroundWork(room.taskId, owner.service.getTask(room.taskId).messageQueue!.runId!, { message: "I’ll check the revision." });
    await owner.resources.close();
    live = [];
    owner = await open();
    assert.match((await notes()).at(-1)!, /before I could confirm/);
    assert.equal(pushes.mock.callCount(), 2);
    await owner.resources.close();
    owner = await open();
    assert.equal((await notes()).length, 4);
    assert.equal(pushes.mock.callCount(), 2);
  } finally { await owner.resources.close(); }
});

test("Pinky can clarify a reminder and save it from its next turn through the scheduling tool", async t => {
  let launch!: import("../../src/modules/agents/domain/execution.js").StartArgs;
  let finish!: (text: string) => void;
  const backend: RunnerBackend = { listLive: async () => [], agentRunner: () => ({ agent: "codex", start(args, emit) {
    launch = args;
    const done = new Promise<void>(resolve => {
      finish = text => {
        emit({ taskId: args.taskId, kind: "assistant_text", payload: { text, phase: "final" } });
        emit({ taskId: args.taskId, kind: "result", payload: { is_error: false } });
        resolve();
      };
    });
    return { done, cancel() {}, steer: () => false, interrupt: () => false, approve: () => false, answer: () => false };
  } }) };
  const f = fixture(t, false, { withPinky: true }, backend);
  const pinky = f.pinky!.service;
  await pinky.init();
  f.closeListener(await startSessionControl(f.dir, f.service, undefined, undefined, undefined, () => pinky));
  const device = { timeZone: "Asia/Seoul", endpoint: "https://push.example.test/device" };
  const room = pinky.createTask({ origin: "pinky", repoId: "pinky-global", agent: "codex", prompt: "일요일에 책을 반납하라고 알려줘", pinkyDevice: device });
  assert.equal(launch.pinkyTool?.brain?.provider, "codex");
  assert.equal(room.pinkyReminders, undefined);
  finish("일요일 몇 시에 알려드릴까요?");
  await new Promise(resolve => setImmediate(resolve));
  pinky.submitMessage(room.taskId, { clientMessageId: crypto.randomUUID(), text: "오후 12시에 알려줘", expectedRunId: null, mode: "send", pinkyDevice: device });
  assert.deepEqual(launch.pinkyTool!.brain!.history.map(item => item.text),
    ["일요일에 책을 반납하라고 알려줘", "일요일 몇 시에 알려드릴까요?"]);
  assert.equal(launch.prompt, "오후 12시에 알려줘");
  assert.ok(!launch.prompt.includes(device.endpoint));
  const requestKey = launch.pinkyTool!.brain!.requestKey;
  const day = new Date(Date.now() + 86_400_000);
  day.setUTCDate(day.getUTCDate() + (7 - day.getUTCDay()) % 7);
  const date = day.toISOString().slice(0, 10);
  const input = { requestKey, when: date + "T12:00:00+09:00", topic: "책 반납할 시간이에요." };
  const call = (args: typeof input) => controlRequest(launch.pinkyTool!.directory, "/pinky/reminder", {
    taskId: room.taskId, runId: launch.pinkyTool!.runId, input: args,
  });
  await assert.rejects(call({ ...input, when: date + "T12:00:00Z" }));
  await assert.rejects(call({ ...input, requestKey: requestKey + 100 }));
  const saved = await call(input);
  assert.deepEqual(await call(input), saved);
  assert.equal(pinky.getTask(room.taskId).pinkyReminders?.length, 1);
  const pushes: string[] = [];
  f.push.notify = (_message, endpoint) => { pushes.push(endpoint!); };
  pinky.deliverPinkyReminders(Date.parse(input.when));
  assert.deepEqual(pushes, [device.endpoint]);
  await call(input);
  assert.equal(pinky.getTask(room.taskId).pinkyReminders, undefined);
  const events = pinky.taskHistory(room.taskId).events.map(row => row.event);
  assert.ok(events.some(event => event.kind === "assistant_text" && event.payload.text === input.topic && event.payload.replyTo?.key === requestKey));
  assert.deepEqual(f.service.listTasks(), []);
  finish("일요일 낮 12시에 알려드릴게요.");
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(call(input));
});

test("Pinky starts without a Space and reads the current cross-project index on later turns", async t => {
  const starts: import("../../src/modules/agents/domain/execution.js").StartArgs[] = [];
  let complete!: () => void;
  const backend: RunnerBackend = {
    listLive: async () => [],
    agentRunner: agent => ({ agent, start(args, emit) {
      starts.push(args);
      const sessionId = args.ephemeral ? "temporary-" + starts.length : "pinky-session-" + agent;
      return { done: new Promise<void>(resolve => {
        complete = () => {
          if (args.messageId) emit({ taskId: args.taskId, kind: "status", payload: { subtype: "message_delivered", messageId: args.messageId } });
          emit({ taskId: args.taskId, sessionId, kind: "assistant_text", payload: { text: "The draft is ready.", phase: "final" } });
          emit({ taskId: args.taskId, sessionId, kind: "result", payload: { is_error: false } });
          resolve();
        };
      }), steer: () => false, interrupt: () => false, approve: () => false, answer: () => false, cancel() {} };
    } }),
  };
  const f = fixture(t, false, { withPinky: true }, backend);
  await f.service.init();
  await f.pinky!.service.init();
  const post = (input: object, path = "/api/pinky/threads") => f.app.request(path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  const input = { clientRequestId: "da5986d8-3048-40a6-9e5e-9fa99519a5f3", agent: "codex", prompt: "Help me plan the day" };
  assert.equal((await post(input, "/api/tasks")).status, 400);
  assert.equal((await post({ ...input, repoId: "pinky-global" }, "/api/tasks")).status, 400);
  const response = await post(input);
  assert.equal(response.status, 201);
  const { task } = await response.json();
  assert.match(task.taskId, /^p_/);
  assert.equal(f.db.getTask(task.taskId), undefined);
  assert.equal((await f.app.request("/api/tasks/" + task.taskId)).status, 404);
  assert.deepEqual((await (await f.app.request("/api/tasks")).json()).tasks, []);
  assert.equal((await (await f.app.request("/api/pinky/threads")).json()).tasks[0].taskId, task.taskId);
  assert.deepEqual(f.service.listRepos(), []);
  assert.equal(task.prompt, input.prompt);
  assert.equal(starts[0].ephemeral, true);
  assert.equal(starts[0].prompt.split(input.prompt).length, 2, "the current message appears once");
  const index = join(starts[0].cwd, "spaces.json");
  assert.deepEqual(JSON.parse(readFileSync(index, "utf8")), { spaces: [], tasks: [] });
  const brain = (n: number) => starts[n].pinkyTool!.brain!;
  assert.equal(brain(0).index, index);
  assert.equal(brain(0).provider, "codex", "clients without a Brain preference use the chat account");
  for (const id of ["alpha", "beta"]) {
    const path = join(f.dir, id);
    mkdirSync(path);
    f.db.insertRepo({ id, name: id, path, vcs: "none", defaultBaseRef: "", createdAt: 1 });
  }
  complete();
  await new Promise(resolve => setImmediate(resolve));
  const normal = f.service.createTask({ repoId: "beta", agent: "codex", prompt: "", authoredText: true,
    images: [{ mediaType: "application/octet-stream", data: "WA==", file: { name: "notes.txt" } }] });
  assert.equal(normal.prompt, "");
  const dispatch = f.service.taskHistory(normal.taskId).events.find(row => (row.event.payload as { subtype?: string })?.subtype === "dispatch");
  assert.equal((dispatch?.event.payload as { text?: string })?.text, "");
  assert.equal(starts[1].prompt, "See the attached file(s).");
  assert.equal(starts[1].ephemeral, undefined, "ordinary tasks retain native history");
  complete();
  await new Promise(resolve => setImmediate(resolve));
  f.pinky!.service.followup(task.taskId, "Find related projects");
  assert.deepEqual(starts[2].additionalDirectories?.sort(), ["alpha", "beta"].map(id => join(f.dir, id)));
  assert.equal(starts[2].cwd, starts[0].cwd);
  assert.equal(starts[2].ephemeral, true);
  assert.equal(starts[2].resumeId, undefined);
  assert.deepEqual(brain(2).history.map(item => item.text), [input.prompt, "The draft is ready."]);
  assert.equal(starts[2].prompt.split("Find related projects").length, 2);
  assert.doesNotMatch(starts[2].prompt, /"replyTo"|quoted reference/);
  assert.deepEqual(JSON.parse(readFileSync(index, "utf8")).spaces.map((s: { id: string }) => s.id).sort(), ["alpha", "beta"]);
  const catalog = JSON.parse(readFileSync(index, "utf8"));
  assert.deepEqual(catalog.tasks.map((entry: { url: string }) => entry.url), ["/#/task/" + normal.taskId]);
  assert.deepEqual(f.service.listTasks().map(task => task.taskId), [normal.taskId]);
  const retry = await post({ ...input, origin: "pinky" });
  assert.equal((await retry.json()).task.taskId, task.taskId);
  assert.equal(starts.length, 3);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.pinky!.service.getTask(task.taskId).sessionId, "temporary-3");
  assert.equal(f.pinky!.service.getTask(task.taskId).status, "idle");
  assert.throws(() => f.pinky!.service.handoff(task.taskId), /Continue this conversation in Pinky/);
  const current = async () => (await (await f.app.request("/api/pinky/home")).json()).task;
  assert.equal(await current(), null, "a read must not create a chat or select an older one");
  const homeRequest = () => post({ agent: "codex" }, "/api/pinky/home");
  const home = (await (await homeRequest()).json()).task;
  assert.match(home.taskId, /^p_home_/);
  assert.equal((await current()).taskId, home.taskId);
  const search = (query: string) => post({ query }, "/api/pinky/search");
  assert.equal((await search("  ")).status, 400);
  const found = await search("DRAFT");
  assert.equal(found.headers.get("cache-control"), "no-store");
  const matches = (await found.json()).messages;
  assert.deepEqual(matches.map((message: { room: string }) => message.room), [task.taskId, task.taskId],
    "find earlier Pinky answers without the identical ordinary Task answer");
  assert.equal((await (await search("related projects")).json()).messages[0].role, "user");
  assert.equal(home.prompt, "");
  assert.equal((await (await homeRequest()).json()).task.taskId, home.taskId);
  const now = Date.now() + 8 * 86400_000;
  const preference = () => f.app.request("/api/pinky/preference");
  assert.deepEqual(await (await preference()).json(), { enabled: null });
  const cursor = f.pinky!.service.eventCursor(home.taskId);
  f.pinky!.memory.configure({ type: "enable", brain: "chat", home: { agent: "codex" } });
  assert.deepEqual(await (await preference()).json(), { enabled: true });
  await f.pinky!.memory.tick(now, () => ({ async think({ event }) {
    assert.equal(event.type, "wakeup");
    assert.match(event.reason, /notes.txt/);
    return { type: "tool_call", name: "project_insight", args: { project: 0, message: "Review notes.txt before publishing?" } };
  } }));
  assert.equal(f.pinky!.service.eventCursor(home.taskId), cursor + 1);
  assert.equal(starts.length, 3);
  assert.equal(f.db.getTask(home.taskId), undefined);
  const homeMessages = "/api/pinky/threads/" + home.taskId + "/messages";
  const missingReply = await post({ clientMessageId: "cf733782-a627-4fa5-8088-4481d0cedfd8", mode: "queue", text: "Wrong source", replyToKey: 999, expectedRunId: null }, homeMessages);
  assert.equal(missingReply.status, 400);
  const sourceKey = f.pinky!.service.taskHistory(home.taskId).events.find(row => row.event.kind === "assistant_text" && row.event.payload.messageId === "pinky-note:welcome")!.seq;
  f.pinky!.service.setPinkyLanguage("ko");
  const reply = await post({ clientMessageId: "798ecea1-3375-40c9-a557-75b92e2f1415", replyToKey: sourceKey, mode: "queue", text: "Yes, pick it up", expectedRunId: null },
    "/api/pinky/threads/" + home.taskId + "/messages");
  assert.equal(reply.status, 202);
  assert.equal(brain(3).language, "ko");
  assert.ok(brain(3).history.some(item => item.text.includes("notes.txt")));
  assert.match(starts[3].prompt, /quoted reference.*What would you like to pick up today.*Yes, pick it up/s);
  const service = f.pinky!.service;
  service.accountProfiles = new LocalAccountProfiles(f.dir);
  const profile = mkdtempSync(join(f.dir, "pinky-login-"));
  service.changeAccount({ action: "add", agent: "claude", name: "Team", directory: profile });
  const accountId = service.listAccounts().accounts.find(a => a.name === "Team")!.id;
  const change = (path: string, previousAccountId = "local-codex", target = accountId) => f.app.request(path + "/pinky-account", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: "claude", accountId: target, previousAccountId }),
  });
  const thread = "/api/pinky/threads/" + home.taskId;
  assert.equal((await change(thread)).status, 409);
  assert.equal((await change("/api/tasks/" + normal.taskId)).status, 400);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  const history = (await (await f.app.request(thread + "/history?format=transcript")).json()).transcript;
  const userReply = history.find((row: any) => row.item?.event?.payload?.text === "Yes, pick it up");
  assert.equal(userReply.item.event.payload.replyTo.key, sourceKey);
  assert.equal(brain(3).requestKey, userReply.key);
  assert.deepEqual(history.find((row: any) => row.item?.text === "The draft is ready.").item.replyTo,
    { key: userReply.key, role: "user", text: "Yes, pick it up" });
  assert.equal((await change(thread, "local-codex", "missing")).status, 400);
  assert.equal((await change(thread)).status, 200);
  assert.equal((await change(thread)).status, 200);
  assert.equal((await change(thread, "local-codex", "local-claude")).status, 409);
  assert.equal((await (await homeRequest()).json()).task.sessionControl.accountId, accountId);
  const stale = await post({ clientMessageId: "2a204019-b53a-44fc-9d0f-71291416d451", mode: "send", text: "Old destination",
    expectedAccountId: "local-codex", expectedRunId: null }, thread + "/messages");
  assert.equal(stale.status, 409);
  const plain = await post({ clientMessageId: crypto.randomUUID(), mode: "send", text: "What did we decide?", expectedRunId: null }, homeMessages);
  assert.equal(plain.status, 202);
  assert.equal(starts[4].resumeId, undefined);
  assert.equal(starts[4].ephemeral, undefined);
  assert.equal(starts[4].providerHome, profile);
  assert.equal(starts[4].prompt, "What did we decide?");
  assert.equal(brain(4).provider, "claude");
  assert.equal(brain(4).home, profile);
  assert.match(JSON.stringify(brain(4).history), /Yes, pick it up.*The draft is ready/s);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  const room = (await (await f.app.request(thread + "/history?format=transcript")).json()).transcript;
  const plainRequest = room.find((row: any) => row.item?.event?.payload?.text === "What did we decide?");
  assert.equal(plainRequest.item.event.payload.replyTo, undefined);
  assert.equal(brain(4).requestKey, plainRequest.key);
  const answer = room.find((row: any) => row.key > plainRequest.key && row.item?.text === "The draft is ready.");
  assert.equal(answer.item.replyTo, undefined);
  service.setPinkyLanguage("en");
  service.followup(home.taskId, "Continue here");
  assert.equal(brain(5).language, "en");
  assert.equal(starts[5].resumeId, undefined);
  assert.equal(starts[5].providerHome, profile);
  assert.doesNotMatch(starts[5].prompt, /Yes, pick it up/);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  const otherProfile = mkdtempSync(join(f.dir, "pinky-personal-"));
  service.changeAccount({ action: "add", agent: "claude", name: "Personal", directory: otherProfile });
  const otherId = service.listAccounts().accounts.find(a => a.name === "Personal")!.id;
  assert.equal((await change(thread, accountId, otherId)).status, 200);
  service.followup(home.taskId, "One more question");
  assert.equal(starts[6].resumeId, undefined);
  assert.equal(starts[6].providerHome, otherProfile);
  assert.equal(brain(6).home, otherProfile);
  const later = { clientMessageId: "4d0535c1-7b5c-4a74-94cf-49b8ad5cc58d", replyToKey: sourceKey,
    mode: "queue", text: "Back to the earlier message", expectedRunId: service.getTask(home.taskId).messageQueue?.runId };
  assert.equal((await post(later, homeMessages)).status, 202);
  assert.equal(starts.length, 7);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(starts[7].prompt, /quoted reference.*What would you like to pick up today.*Back to the earlier message/s);
  assert.equal((await post(later, homeMessages)).status, 202);
  assert.equal(starts.length, 8);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  const due = Date.now() + 60_000;
  service.setPinkyReminder(home.taskId, due, undefined, userReply.key);
  service.deliverPinkyReminders(due);
  service.steer(home.taskId, "Tell me more about that.");
  assert.equal(brain(8).requestKey, service.eventCursor(home.taskId));
  const reminder = brain(8).history.at(-1)!;
  assert.match(reminder.text, /message you wanted to revisit/);
  assert.equal(brain(8).history.find(item => item.key === reminder.replyTo?.key)?.text, "Yes, pick it up");
  assert.equal(starts[8].prompt, "Tell me more about that.");
  complete();
  await new Promise(resolve => setImmediate(resolve));
});
