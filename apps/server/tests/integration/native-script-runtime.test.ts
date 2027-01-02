import { ExecutionStore } from "../../src/modules/agents/adapters/outbound/execution-store.js";
import { prepareLaunch } from "../../src/modules/agents/adapters/outbound/execution-launch.js";
import { TerminalStore } from "../../src/modules/terminals/adapters/outbound/sqlite-terminal-store.js";
import { terminalFiles } from "../../src/modules/terminals/adapters/outbound/terminal-files.js";
import { unixTransport } from "../../src/modules/terminals/adapters/outbound/linux.js";
import type { TerminalFrame } from "@palmagent/shared/terminals";
import { installScheduler } from "../support/task-api.js";
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { Db } from "../../src/composition/database.js";
import { NativeRoutineRuntime } from "../../src/modules/routines/adapters/outbound/native-routine-runtime.js";
import { applicationRequest } from "../../src/platform/ipc/application-runtime.js";
import { daemonRequest } from "../../src/platform/process/daemon-client.js";
import { DaemonStatusSchema } from "@palmagent/shared/daemon";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
async function until(predicate: () => unknown | Promise<unknown>, label: string) {
  for (let i = 0; i < 800; i++) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out: ${label}`);
}

test("native scripts schedule and persist without web, recover without replay, and hand off on rollback", { timeout: 90_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "native-script-test-"));
  const release = join(root, "releases/first");
  const artifact = join(release, `daemon/${process.platform}-${process.arch}`);
  for (const directory of ["daemon", "runtimes", "repo", `releases/first/daemon/${process.platform}-${process.arch}`]) mkdirSync(join(root, directory), { recursive: true, mode: 0o700 });
  const binary = join(artifact, "palmagentd");
  for (const name of ["palmagentd", "palmagent-runtime"]) copyFileSync(join(repository, "target/debug", name), join(artifact, name));
  copyFileSync(binary, join(root, "daemon/launcher"));
  const node = join(root, "runtimes/node"); copyFileSync(process.execPath, node);
  const version = JSON.parse(execFileSync(join(artifact, "palmagent-runtime"), ["version"], { encoding: "utf8" }));
  writeFileSync(join(release, "daemon/manifest.json"), JSON.stringify({ ...version, apiArtifacts: installScheduler(root, release), applicationRuntime: 1, hostReadiness: 1, routineHost: 1, terminalHost: 1, executionHost: 1 }));
  writeFileSync(join(release, "package.json"), '{"type":"module"}');
  buildSync({ stdin: { contents: `
    import { NativeRoutineRuntime } from ${JSON.stringify(join(repository, "apps/server/src/modules/routines/adapters/outbound/native-routine-runtime.ts"))};
    import { createHostReadiness } from ${JSON.stringify(join(repository, "apps/server/src/platform/process/host-readiness.ts"))};
    const ready = createHostReadiness();
    await new NativeRoutineRuntime(${JSON.stringify(root)}).connect(${JSON.stringify(release)});
    ready(); setInterval(() => {}, 1000);
  `, resolveDir: repository, loader: "ts" }, outfile: join(release, "server.js"), bundle: true, platform: "node", format: "esm", target: "node24" });
  writeFileSync(join(release, "routine-host.js"), 'throw new Error("Native releases must not start the Node routine host");');
  const preference = join(root, "telemetry.json");
  const consent = { schemaVersion: 3, enabled: true, disclosed: true, revision: "00000000-0000-4000-8000-000000000001" };
  writeFileSync(preference, JSON.stringify(consent));
  type Sample = { points: { name: string; count: number; attributes: { operation?: string; outcome?: string } }[] };
  const snapshot = async () => (await applicationRequest(root, "/telemetry")).value as {
    telemetry: Sample | null; terminals: { version: string; telemetry: Sample }[];
  };
  const config = { protocol: 1, daemon: binary, release, node,
    environment: { PATH: process.env.PATH, PALMAGENT_HOME: root }, isolation: "process-group",
    limits: { memoryHigh: 1024, memoryMax: 2048, tasks: 64, webTasks: 64, cpuPercent: 100, nofile: 1024 } };
  writeFileSync(join(root, "daemon/config.json"), JSON.stringify(config), { mode: 0o600 });
  const db = new Db(join(root, "palmagent.db"));
  db.insertRepo({ id: "space", name: "test", path: join(root, "repo"), vcs: "none", defaultBaseRef: "HEAD", createdAt: 1 });
  const daemon = spawn(binary, ["serve", "--data-dir", root], { stdio: "ignore" });
  const status = async () => DaemonStatusSchema.parse(await daemonRequest(root, { action: "status" }));
  t.after(async () => {
    try { await daemonRequest(root, { action: "stop" }); } finally { daemon.kill(); db.close(); rmSync(root, { recursive: true, force: true }); }
  });
  await until(async () => { try { return await status(); } catch { return false; } }, "daemon startup");
  const native = new NativeRoutineRuntime(root);
  try { await native.connect(release); } catch (error) {
    console.error(await status());
    for (const name of readdirSync(join(root, "daemon/logs"))) console.error(name, readFileSync(join(root, "daemon/logs", name), "utf8"));
    throw error;
  }
  await t.test("the daemon launches the retained Go execution host and accepts its readiness", async t => {
    const store = new ExecutionStore(join(root, "executions"));
    t.after(() => store.close());
    writeFileSync(join(release, "provider.js"), `
      import { writeSync } from "node:fs";
      writeSync(3, JSON.stringify({kind:"ready"}) + "\\n");
      process.stdin.once("data", message => {
        writeSync(3, JSON.stringify({kind:"receipt", command: JSON.parse(message), result:"delivered"}) + "\\n");
        writeSync(3, JSON.stringify({kind:"exit", lost:false}) + "\\n");
        process.exit(0);
      });
    `);
    const record = store.reserve({ taskId: "example", agent: "codex", cwd: join(root, "repo"), prompt: "fixture" }, release, node);
    store.admit(1);
    prepareLaunch(store, record);
    const id = record.id;
    await daemonRequest(root, { action: "launch", kind: "execution", id });
    await until(async () => {
      const host = await daemonRequest(root, { action: "inspect", kind: "execution", id }) as { child?: { pid: number }; lifecycle: { readiness: string } };
      return host.lifecycle.readiness === "ready" && host.child?.pid === store.get(id).pid;
    }, "execution readiness");
    assert.equal(realpathSync(join("/proc", String(store.get(id).pid), "exe")), join(artifact, "palmagent-api"));
    const receipt = crypto.randomUUID();
    assert.equal(store.enqueue(id, receipt, { kind: "cancel" }), "accepted");
    await until(() => store.get(id).state === "finished", "provider completion");
    assert.equal(store.command(id, receipt)?.result, "delivered");
  });
  await t.test("retained native shell preserves its writer, dimensions and output across viewer replacement", async t => {
    const directory = join(root, "terminals");
    const registry = new TerminalStore(directory);
    t.after(() => registry.close());
    const { record } = registry.reserve({ directory, requestId: crypto.randomUUID(), release, node,
      repoId: "space", title: "Shell", initialCwd: join(root, "repo"), cols: 80, rows: 24 });
    const { id } = record;
    terminalFiles.writeLaunchDescriptor(directory, record);
    await daemonRequest(root, { action: "launch", kind: "terminal", id });
    await until(() => registry.get(id)?.state === "running", "shell readiness");
    async function viewer() {
      const channel = await unixTransport.connect(directory, id);
      t.after(() => channel.close());
      const frames: TerminalFrame[] = [];
      channel.onMessage(v => frames.push(v as TerminalFrame));
      await until(() => frames.some(v => v.type === "control"), "initial terminal control");
      return { channel, frames };
    }
    const first = await viewer();
    await until(async () => (await snapshot()).terminals.some(batch =>
      batch.version === version.version && batch.telemetry.points.some(point => point.attributes.operation === "terminal.start")),
      "native shell readiness measurement");
    assert.deepEqual((await snapshot()).terminals, []);
    first.channel.send({ type: "claim-control" });
    await until(() => first.frames.some(v => v.type === "control" && v.writable && v.epoch === 1), "writer claim");
    first.channel.send({ type: "resize", epoch: 1, cols: 97, rows: 28 });
    first.channel.send({ type: "input", epoch: 1, data: "printf 'ready-%s\\n' 'shell'; stty size\r" });
    await until(() => first.frames.map(v => v.type === "output" ? v.data : "").join("").includes("28 97"), "PTY resize");
    const second = await viewer();
    const snap = second.frames[0];
    assert.ok(snap.type === "snapshot" && snap.cols === 97 && snap.rows === 28 && snap.data.includes("ready-shell"));
    second.channel.send({ type: "claim-control" });
    await until(() => second.frames.some(v => v.type === "control" && v.writable && v.epoch === 2), "takeover");
    first.channel.send({ type: "input", epoch: 1, data: "exit 42\r" });
    second.channel.send({ type: "input", epoch: 2, data: "exit 7\r" });
    await until(() => registry.get(id)?.state === "closing", "shell exit");
    assert.equal(registry.get(id)?.exitCode, 7);
    assert.ok(second.frames.some(v => v.type === "exit" && v.exitCode === 7));
  });
  const create = (command: string, preset: "manual" | "hourly" = "manual") => native.create({ repoId: "space", kind: "script", script: { command, timeoutSeconds: 20 }, preset });
  const agent = await native.create({ repoId: "space", kind: "agent", agent: "codex", prompt: "Plan", preset: "manual" });
  const first = (await native.run(agent.id)).dispatch!;
  assert.equal(first.task.accountId, "local-codex");
  await native.update(agent.id, { prompt: "Later edit" });
  assert.deepEqual(await native.agentTick(true), first);
  await assert.rejects(native.settleDispatch(first.id, { taskId: "t_wrong" }, false));
  assert.deepEqual(await native.nextDispatch(), first);
  const taskId = "t_" + first.task.clientRequestId;
  await assert.rejects(native.settleDispatch(first.id, { taskId }, false), "an ID alone cannot confirm delivery");
  db.insertTask({ taskId, repoId: "space", agent: "codex", prompt: "Plan", permission: first.task.permission ?? "read-only",
    status: "idle", interrupted: false, createdAt: 1, updatedAt: 1, lastActivityAt: 1 });
  const settled = await native.settleDispatch(first.id, { taskId }, true);
  assert.equal(settled.next, null);
  assert.equal((await native.runs(agent.id))[0].taskId, taskId);
  await native.remove(agent.id);

  const finished = async (id: string) => {
    await until(async () => (await native.runs(id))[0]?.status !== "running", "completion persisted");
    return (await native.runs(id))[0];
  };
  // No web application code runs in this fixture: the placeholder web process can
  // be suspended while native admission, scheduling and completion remain active.
  await until(async () => (await status()).web?.lifecycle?.readiness === "ready", "web bootstrap readiness");
  const web = (await status()).web!;
  process.kill(z.object({ pid: z.number().int().positive() }).parse(web.child).pid, "SIGSTOP");
  const scheduled = await create("printf scheduled", "hourly");
  db.updateRoutine({ ...scheduled, nextRunAt: Date.now() - 1 });
  // Rearm the clock after moving the fixture deadline. The notification socket
  // must remain available even while the web coordinator is suspended.
  const subscription = new AbortController();
  const changes = native.changes(subscription.signal);
  const initial = (await changes.next()).value!;
  const marker = await create("true");
  let notification = (await changes.next()).value!;
  while (notification.revision <= initial.revision) notification = (await changes.next()).value!;
  assert.equal(notification.instance, initial.instance);
  await changes.return(undefined);
  await native.remove(marker.id);
  await until(async () => (await native.runs(scheduled.id)).length, "scheduled admission without web");
  assert.equal((await finished(scheduled.id)).output, "scheduled");
  const measurements = (await snapshot()).telemetry!.points;
  assert(!Object.hasOwn((await applicationRequest(root, "/health")).value as object, "telemetry"));
  for (const operation of ["routine.create", "routine.queue", "routine.poll", "routine.storage.write"]) {
    assert(measurements.some(p => p.attributes.operation === operation && p.count > 0), operation);
  }
  await until(async () => (await snapshot()).telemetry!.points.some(p => p.name === "palmagent.process.memory.usage"), "native self resources");
  assert((await snapshot()).telemetry!.points.some(p => p.name === "palmagent.process.cpu.utilization"));
  process.kill(z.object({ pid: z.number().int().positive() }).parse(web.child).pid, "SIGCONT");

  const held = await create("echo once >> invocations; touch started; while [ ! -f finish ]; do sleep 0.1; done; printf retained");
  await native.run(held.id);
  await until(() => existsSync(join(root, "repo/started")), "script started");
  const heldRun = (await native.runs(held.id))[0];
  // The child may run before its guardian persists the process identity.
  await until(async () => {
    const host = await daemonRequest(root, { action: "inspect", kind: "routine", id: heldRun.id.toString(16) }) as { child?: { pid: number } | null };
    return Boolean(host.child);
  }, "routine host identity persisted");
  const host = await daemonRequest(root, { action: "inspect", kind: "routine", id: heldRun.id.toString(16) }) as { child: { pid: number } };
  assert.equal(readFileSync(`/proc/${host.child.pid}/cmdline`, "utf8").split("\0")[1], "routine-host");
  await assert.rejects(native.run(held.id), /already running/);
  await assert.rejects(native.remove(held.id), /running/);
  assert((await snapshot()).telemetry!.points.some(p => p.attributes.operation === "routine.run" && p.attributes.outcome === "error"));
  writeFileSync(preference, JSON.stringify({ ...consent, enabled: false, revision: "00000000-0000-4000-8000-000000000002" }));
  assert.equal((await snapshot()).telemetry, null);
  const before = await native.status();
  const application = (await status()).application!;
  process.kill(z.object({ pid: z.number().int().positive() }).parse(application.child).pid, "SIGKILL");
  await until(async () => { try { return (await native.status()).instance !== before.instance; } catch { return false; } }, "native recovery");
  writeFileSync(join(root, "repo/finish"), "");
  assert.equal((await finished(held.id)).output, "retained");
  assert.equal(readFileSync(join(root, "repo/invocations"), "utf8"), "once\n");
  const recovered = await native.status();
  await daemonRequest(root, { action: "replace" });
  await until(async () => { try { return await status(); } catch { return false; } }, "daemon replacement");
  assert.equal((await native.status()).instance, recovered.instance);
  await daemonRequest(root, { action: "restart-web" });
  assert.equal((await native.status()).instance, recovered.instance);
  assert(!(await daemonRequest(root, { action: "list" }) as { hosts: { kind: string }[] }).hosts.some(h => h.kind === "application"));

  const cancelled = await create("sleep 10; touch must-not-run");
  await native.run(cancelled.id);
  await native.stop(cancelled.id);
  assert.equal((await native.runs(cancelled.id))[0].status, "interrupted");
  assert(!existsSync(join(root, "repo/must-not-run")));
  const changed = await native.update(held.id, { title: "updated", script: { command: "printf changed" } });
  assert.equal(changed.script!.timeoutSeconds, 20);
  assert.equal((await native.list()).find(r => r.id === held.id)?.title, "updated");

  // Selecting a pre-capability release stops the sole native writer before its
  // older web can resume the legacy scheduler. Retained script hosts survive.
  const retained = await create("echo once >> rollback-invocations; touch rollback-started; while [ ! -f rollback-finish ]; do sleep 0.05; done; printf rollback-retained");
  await native.run(retained.id);
  await until(() => existsSync(join(root, "repo/rollback-started")), "retained host starts before rollback");
  const retainedRun = (await native.runs(retained.id))[0];
  const rollback = join(root, "releases/legacy"); mkdirSync(rollback, { mode: 0o700 });
  writeFileSync(join(rollback, "server.js"), "setInterval(() => {}, 1000);\n");
  writeFileSync(join(root, "daemon/config.json"), JSON.stringify({ ...config, release: rollback }), { mode: 0o600 });
  await daemonRequest(root, { action: "restart-web" });
  await assert.rejects(native.status());
  assert.equal((await status()).application?.alive, false);
  const retainedHost = await daemonRequest(root, { action: "inspect", kind: "routine", id: retainedRun.id.toString(16) }) as { alive: boolean };
  assert.equal(retainedHost.alive, true);
  writeFileSync(join(root, "repo/rollback-finish"), "");
  await until(() => existsSync(join(root, "routines", `${retainedRun.id.toString(16)}.result`)), "retained native result survives rollback");
  writeFileSync(join(root, "daemon/config.json"), JSON.stringify(config), { mode: 0o600 });
  await daemonRequest(root, { action: "restart-web" });
  await until(async () => { try { return await native.status(); } catch { return false; } }, "native scheduler returns");
  assert.equal((await finished(retained.id)).output, "rollback-retained");
  assert.equal(readFileSync(join(root, "repo/rollback-invocations"), "utf8"), "once\n");
});
