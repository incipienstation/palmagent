import { buildClaudeUserMessage } from "../../src/modules/agents/adapters/outbound/claude-messages.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AGENT_HOOK_STOPPED, CLI_DEFAULT_PERMISSION, PERMISSIONS, type AnswerRequest, type QuestionRequest } from "@palmagent/shared";
import { buildClaudeArgv, ClaudeSocketRunner } from "../../src/modules/agents/adapters/outbound/claude-socket.js";
import { buildCodexArgv, CodexRunner } from "../../src/modules/agents/adapters/outbound/codex.js";
import { InProcessBackend } from "../../src/modules/agents/adapters/outbound/inproc-backend.js";
import { getRunner } from "../../src/modules/agents/adapters/outbound/runner.js";
import type { Emit, RawEvent, StartArgs } from "../../src/modules/agents/domain/execution.js";
import type { ProcHandle, ProcessBackend, SpawnSpec } from "../../src/modules/agents/application/ports/outbound/provider-process.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeProc implements ProcHandle {
  readonly turnId: string;
  readonly writes: string[] = [];
  readonly kills: NodeJS.Signals[] = [];
  closeCount = 0;
  private writable = true;
  private lineHandler: (seq: number, line: string) => void = () => {};
  private stderrHandler: (text: string) => void = () => {};
  private exitHandler: (code: number | null) => void = () => {};
  private seq = 0;

  constructor(turnId = "task-1") {
    this.turnId = turnId;
  }

  onLine(cb: (seq: number, line: string) => void): void {
    this.lineHandler = cb;
  }

  onStderr(cb: (text: string) => void): void {
    this.stderrHandler = cb;
  }

  onExit(cb: (code: number | null) => void): void {
    this.exitHandler = cb;
  }

  stdinWritable(): boolean {
    return this.writable;
  }

  writeStdin(data: string): boolean {
    if (!this.writable) return false;
    this.writes.push(data);
    return true;
  }

  closeStdin(): void {
    this.closeCount++;
    this.writable = false;
  }

  kill(signal: NodeJS.Signals): void {
    this.kills.push(signal);
  }

  emit(value: unknown): void {
    this.lineHandler(++this.seq, JSON.stringify(value));
  }

  stderr(text: string): void {
    this.stderrHandler(text);
  }

  exit(code: number | null = 0): void {
    this.writable = false;
    this.exitHandler(code);
  }
}

class FakeBackend implements ProcessBackend {
  readonly proc: FakeProc;
  readonly specs: SpawnSpec[] = [];
  attachCalls: Array<{ turnId: string; fromSeq?: number }> = [];

  constructor(proc = new FakeProc()) {
    this.proc = proc;
  }

  agentRunner(agent: import("@palmagent/shared").AgentKind) { return getRunner(agent); }

  start(spec: SpawnSpec): ProcHandle {
    this.specs.push(spec);
    return this.proc;
  }

  attach(turnId: string, fromSeq?: number): ProcHandle | undefined {
    this.attachCalls.push({ turnId, fromSeq });
    return this.proc;
  }

  async listLive(): Promise<string[]> {
    return [this.proc.turnId];
  }
}

function startArgs(overrides: Partial<StartArgs> = {}): StartArgs {
  return {
    taskId: "task-1",
    cwd: "/workspace/repository",
    prompt: "contract prompt",
    ...overrides,
  };
}

function captureEvents(): {
  events: Array<{ event: RawEvent; seq?: number }>;
  emit: Emit;
} {
  const events: Array<{ event: RawEvent; seq?: number }> = [];
  return {
    events,
    emit: (event, seq) => events.push({ event, seq }),
  };
}

function writtenJson(proc: FakeProc): any[] {
  return proc.writes.map((line) => JSON.parse(line));
}

function eventSubtype(event: RawEvent | undefined): string | undefined {
  if (!event?.payload || typeof event.payload !== "object") return undefined;
  return "subtype" in event.payload && typeof event.payload.subtype === "string"
    ? event.payload.subtype
    : undefined;
}

test("Claude launch contract covers resume settings and safe permission fallback", () => {
  assert.deepEqual(
    buildClaudeArgv({
      permission: "bypassPermissions",
      model: "claude-contract-model",
      effort: "high",
      resumeId: "session-1",
    }),
    [
      "-p",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--allow-dangerously-skip-permissions",
      "--permission-mode", "bypassPermissions",
      "--permission-prompt-tool", "stdio",
      "--model", "claude-contract-model",
      "--effort", "high",
      "--resume", "session-1",
    ],
  );
  const safeArgs = buildClaudeArgv({ permission: "unknown" });
  assert.equal(safeArgs[safeArgs.indexOf("--permission-mode") + 1], "acceptEdits");
});

test("permission catalog values reach each adapter's native launch flag", () => {
  const claudeValues = PERMISSIONS.claude.map(({ value }) => value).filter(value => value !== CLI_DEFAULT_PERMISSION);
  assert(!buildClaudeArgv({ permission: CLI_DEFAULT_PERMISSION }).includes("--permission-mode"));
  assert.deepEqual(
    claudeValues.map((permission) => buildClaudeArgv({ permission })[buildClaudeArgv({ permission }).indexOf("--permission-mode") + 1]),
    claudeValues,
  );
  const codexValues = PERMISSIONS.codex.map(({ value }) => value).filter(value => value !== CLI_DEFAULT_PERMISSION);
  assert.deepEqual(
    codexValues.map((permission) => {
      const argv = buildCodexArgv({ prompt: "catalog", permission });
      return argv[argv.indexOf("--sandbox") + 1];
    }),
    codexValues,
  );
});

test("Claude user-message contract keeps image blocks before the text block", () => {
  assert.deepEqual(
    buildClaudeUserMessage("contract prompt", [{ mediaType: "image/png", data: "cG5n" }]),
    {
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/png", data: "cG5n" },
          },
          { type: "text", text: "contract prompt" },
        ],
      },
    },
  );
});

test("Codex launch contract keeps dispatch and resume flag forms distinct", () => {
  assert.deepEqual(
    buildCodexArgv(
      {
        prompt: "dispatch prompt",
        permission: "workspace-write",
        model: "codex-contract-model",
        effort: "high",
      },
      ["-i", "/tmp/contract-image.png"],
    ),
    [
      "exec", "dispatch prompt",
      "--json",
      "--skip-git-repo-check",
      "-c", "approval_policy=never",
      "--sandbox", "workspace-write",
      "-c", "model=codex-contract-model",
      "-c", "model_reasoning_effort=high",
      "-i", "/tmp/contract-image.png",
    ],
  );
  assert.deepEqual(
    buildCodexArgv({
      prompt: "resume prompt",
      resumeId: "thread-1",
      permission: "read-only",
    }),
    [
      "exec", "resume", "thread-1", "resume prompt",
      "--json",
      "--skip-git-repo-check",
      "-c", "approval_policy=never",
      "-c", "sandbox_mode=read-only",
    ],
  );
  assert.deepEqual(
    buildCodexArgv({ prompt: "safe default", permission: "unknown" }).slice(-2),
    ["--sandbox", "workspace-write"],
  );
  const legacyNetwork = buildCodexArgv({ prompt: "legacy network", permission: "workspace-write-net" });
  assert.deepEqual(legacyNetwork.slice(legacyNetwork.indexOf("--sandbox")), [
    "--sandbox", "workspace-write",
    "-c", "sandbox_workspace_write.network_access=true",
  ]);
});

test("Claude worker reads the structured result separately from progress", async () => {
  const backend = new FakeBackend();
  const { events, emit } = captureEvents();
  const handle = new ClaudeSocketRunner().start(startArgs({ taskId: "pinky-worker-sample" }), emit, backend);
  assert.ok(backend.specs[0].argv.includes("--json-schema"));
  const structured = { pinkyReport: 2, result: "Checked" };
  backend.proc.emit({ type: "assistant", message: { content: [{ type: "tool_use", name: "StructuredOutput", input: structured }] } });
  backend.proc.emit({ type: "result", subtype: "success", result: "progress", structured_output: structured, is_error: false });
  backend.proc.exit(0);
  await handle.done;
  assert.equal(events.some(({ event }) => event.kind === "tool_call"), false);
  const output = events.find(({ event }) => event.kind === "result")!.event;
  assert.equal((output.payload as { result: string }).result, JSON.stringify(structured));
});

test("Claude runner owns prompt, event normalization, questions, steer, and stop", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new ClaudeSocketRunner().start(
    startArgs({ permission: "plan" }),
    capture.emit,
    backend,
  );

  assert.equal(backend.specs.length, 1);
  assert.equal(backend.specs[0].command, "claude");
  assert.equal(backend.specs[0].cwd, "/workspace/repository");
  assert.deepEqual(writtenJson(backend.proc)[0], {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "text", text: "contract prompt" }],
    },
  });

  backend.proc.emit({
    type: "system",
    subtype: "init",
    session_id: "claude-session",
    model: "claude-contract-model",
    cwd: "/workspace/repository",
    tools: ["Read"],
  });
  backend.proc.emit({
    type: "stream_event",
    event: {
      type: "content_block_delta",
      delta: { type: "text_delta", text: "hello" },
    },
  });
  backend.proc.emit({
    type: "assistant",
    message: {
      content: [{ type: "tool_use", id: "tool-1", name: "Read", input: { file_path: "README.md" } }],
    },
  });
  backend.proc.emit({
    type: "control_request",
    request_id: "approval-1",
    request: {
      subtype: "can_use_tool",
      tool_name: "Bash",
      input: { command: "pnpm test" },
      reason: "Run the requested verification",
    },
  });
  backend.proc.emit({
    type: "control_request",
    request_id: "question-1",
    request: {
      subtype: "can_use_tool",
      tool_name: "AskUserQuestion",
      input: {
        questions: [{ question: "Continue?", header: "Confirm", options: [{ label: "Yes", description: "Continue" }], multiSelect: false }],
      },
    },
  });

  assert.deepEqual(capture.events.map(({ event, seq }) => [event.kind, seq]), [
    ["status", 1],
    ["assistant_text", 2],
    ["tool_call", 3],
    ["approval_request", 4],
    ["question", 5],
  ]);

  assert.equal(handle.approve("approve", undefined, "stale-request"), false);
  assert.equal(handle.approve("approve"), true);
  assert.deepEqual(writtenJson(backend.proc).at(-1), {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: "approval-1",
      response: { behavior: "allow", updatedInput: { command: "pnpm test" } },
    },
  });

  const answer: AnswerRequest = {
    requestId: "question-1",
    answers: [{ question: "Continue?", selected: ["Yes"] }],
  };
  assert.equal(handle.answer(answer), true);
  assert.deepEqual(writtenJson(backend.proc).at(-1), {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: "question-1",
      response: {
        behavior: "allow",
        updatedInput: {
          questions: [{ question: "Continue?", header: "Confirm", options: [{ label: "Yes", description: "Continue" }], multiSelect: false }],
          answers: { "Continue?": "Yes" },
        },
      },
    },
  });

  assert.equal(handle.steer("steered prompt"), true);
  assert.equal(writtenJson(backend.proc).at(-1).request.subtype, "interrupt");
  await delay(300);
  assert.equal(writtenJson(backend.proc).at(-1).message.content[0].text, "steered prompt");
  assert.equal(handle.interrupt(), true);
  handle.cancel();
  assert.deepEqual(backend.proc.kills, ["SIGINT"]);

  backend.proc.stderr("provider warning");
  backend.proc.exit(0);
  await handle.done;
  assert.equal(eventSubtype(capture.events.at(-2)?.event), "stderr");
  assert.equal(eventSubtype(capture.events.at(-1)?.event), "process_exit");
});

test("Claude reattach restores a pending question without replaying the prompt", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const pendingInput = {
    requestId: "question-reattach",
    questions: [{
      question: "Resume?",
      header: "Resume",
      options: [{ label: "Resume", description: "Continue the turn" }],
      multiSelect: false,
    }],
  };
  const handle = new ClaudeSocketRunner().start(
    startArgs({ reattach: true, resumeFromSeq: 12, pendingInput }),
    capture.emit,
    backend,
  );

  assert.deepEqual(backend.attachCalls, [{ turnId: "task-1", fromSeq: 0 }]);
  assert.equal(backend.specs.length, 0);
  backend.proc.emit({
    type: "control_request", request_id: "already-answered",
    request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: pendingInput },
  });
  backend.proc.emit({
    type: "control_request", request_id: "already-denied",
    request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "true" } },
  });
  assert.equal(backend.proc.writes.length, 0);
  assert.equal(capture.events.some(({ event }) => event.kind === "question"), false);
  assert.equal(handle.answer({
    requestId: "question-reattach",
    answers: [{ question: "Resume?", selected: ["Resume"] }],
  }), true);
  assert.equal(writtenJson(backend.proc)[0].response.request_id, "question-reattach");
  backend.proc.exit(0);
  await handle.done;
});

test("Claude replayed activity supersedes an earlier result's idle-close timer", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new ClaudeSocketRunner().start(
    startArgs({ reattach: true, resumeFromSeq: 2 }),
    capture.emit,
    backend,
  );
  backend.proc.emit({ type: "result", is_error: false });
  backend.proc.emit({
    type: "stream_event",
    event: { type: "content_block_delta", delta: { type: "text_delta", text: "continuing" } },
  });
  await delay(1600);
  assert.equal(backend.proc.closeCount, 0);
  backend.proc.emit({ type: "result", is_error: false });
  await delay(1600);
  assert.equal(backend.proc.closeCount, 1);
  backend.proc.exit(0);
  await handle.done;
});

test("In-process missing executable reports a failed exit", async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR || "/tmp", "palmagent-missing-cli-"));
  try {
    const proc = new InProcessBackend().start({
      turnId: "missing-command", command: join(dir, "absent"), argv: [], cwd: dir,
    });
    const code = await new Promise<number | null>((resolve) => proc.onExit(resolve));
    assert.equal(code, -1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Claude stop still closes stdin when output drains without a result", async () => {
  const backend = new FakeBackend();
  const handle = new ClaudeSocketRunner().start(
    startArgs({ reattach: true, resumeFromSeq: 0 }), () => {}, backend,
  );
  backend.proc.emit({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "shell" }] });
  backend.proc.emit({ type: "result", num_turns: 1 });
  assert.equal(handle.interrupt(), true);
  backend.proc.emit({
    type: "stream_event",
    event: { type: "content_block_delta", delta: { type: "text_delta", text: "draining" } },
  });
  await delay(1600);
  assert.equal(backend.proc.closeCount, 1);
  backend.proc.exit(0);
  await handle.done;
});

test("Claude keeps overlapping background runs until their shared reply and ignores ambient work", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const backend = new FakeBackend();
  const proc = backend.proc;
  const handle = new ClaudeSocketRunner().start(startArgs(), () => {}, backend);
  const snapshot = (ids: string[]) => proc.emit({ type: "system", subtype: "background_tasks_changed",
    tasks: [...ids.map(id => ({ task_id: id, run_id: id })), { task_id: "watcher", ambient: true }] });
  const result = (id: string, turns: number) => proc.emit({ type: "result", num_turns: turns,
    origin: { kind: "task-notification", runId: id } });
  snapshot(["a", "b"]);
  proc.emit({ type: "result", num_turns: 1 });
  t.mock.timers.tick(60_000);
  assert.equal(proc.closeCount, 0);
  for (const task_id of ["a", "b"]) proc.emit({ type: "system", subtype: "task_notification", task_id,
    run_id: task_id, status: "completed" });
  snapshot([]);
  result("a", 0);
  t.mock.timers.tick(60_000);
  assert.equal(proc.closeCount, 0);
  result("b", 1);
  t.mock.timers.tick(60_000);
  assert.equal(proc.closeCount, 1);
  proc.exit(0);
  await handle.done;
});

test("Claude result closes idle stdin so one process remains one turn", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new ClaudeSocketRunner().start(startArgs(), capture.emit, backend);
  backend.proc.emit({ type: "result", subtype: "success", result: "done" });
  await delay(1_600);
  assert.equal(backend.proc.closeCount, 1);
  backend.proc.exit(0);
  await handle.done;
});

test("Codex runner normalizes JSONL, has no interactive channel, and cleans images", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new CodexRunner().start(
    startArgs({
      images: [{ mediaType: "image/png", data: Buffer.from("contract-image").toString("base64") }],
      permission: "danger-full-access",
    }),
    capture.emit,
    backend,
  );

  assert.equal(backend.specs[0].command, "codex");
  assert.equal(backend.proc.closeCount, 1);
  const imageIndex = backend.specs[0].argv.indexOf("-i");
  assert.notEqual(imageIndex, -1);
  const imagePath = backend.specs[0].argv[imageIndex + 1];
  assert.equal(existsSync(imagePath), true);

  backend.proc.emit({ type: "thread.started", thread_id: "codex-thread" });
  backend.proc.emit({
    type: "item.completed",
    item: { type: "command_execution", command: "pwd", status: "completed", aggregated_output: "/workspace/repository", exit_code: 0 },
  });
  backend.proc.emit({ type: "item.completed", item: { type: "agent_message", text: "complete" } });
  backend.proc.emit({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } });

  assert.deepEqual(capture.events.map(({ event, seq }) => [event.kind, seq]), [
    ["status", 1],
    ["tool_call", 2],
    ["tool_result", 2],
    ["assistant_text", 3],
    ["result", 4],
  ]);
  assert.equal(handle.steer("later"), false);
  assert.equal(handle.interrupt(), false);
  assert.equal(handle.answer({ requestId: "none", answers: [] }), false);
  handle.cancel();
  assert.deepEqual(backend.proc.kills, ["SIGINT"]);

  backend.proc.exit(0);
  await handle.done;
  assert.equal(existsSync(imagePath), false);
  assert.equal(eventSubtype(capture.events.at(-1)?.event), "process_exit");
});

test("Codex diagnostic items do not fail successful turns, while terminal errors remain errors", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs(), e => events.push(e), backend);
  backend.proc.emit({ type: "thread.started", thread_id: "thread-1" });
  backend.proc.emit({ type: "item.completed", item: { id: "warning", type: "error", message: "Unrecognized configuration setting." } });
  backend.proc.emit({ type: "turn.started" });
  backend.proc.emit({ type: "turn.completed", usage: {} });
  assert.equal(events.some(e => e.kind === "error"), false);
  assert.deepEqual(events[1].payload, { subtype: "diagnostic", message: "Unrecognized configuration setting." });
  assert.equal(events.at(-1)?.kind, "result");
  backend.proc.emit({ type: "error", message: "Provider connection failed" });
  backend.proc.emit({ type: "turn.failed", error: { message: "Invalid model" } });
  assert.deepEqual(events.slice(-2).map(e => e.kind), ["error", "error"]);
  backend.proc.exit(1); await handle.done;
});

test("Codex exit without a terminal event is an error even after diagnostics and exit zero", async () => {
  for (const interactive of [false, true]) for (const reattach of [false, true]) {
    const backend = new FakeBackend(), events: RawEvent[] = [];
    const handle = new CodexRunner().start(startArgs({ reattach, interactive }), e => events.push(e), backend);
    backend.proc.emit({ type: "item.completed", item: { type: "error", message: "Diagnostic" } });
    backend.proc.exit(0); await handle.done;
    assert.equal(events.at(-2)?.kind, "error");
    assert.match((events.at(-2)?.payload as { message: string }).message, /before a terminal turn result/);
    assert.equal((events.at(-2)?.payload as { code: string }).code, "turn_result_missing");
    assert.equal(eventSubtype(events.at(-1)), "process_exit");
  }
});

test("live smoke escalates to SIGKILL when a CLI ignores its timeout interrupt", async () => {
  const binDir = mkdtempSync(join(tmpdir(), "palmagent-smoke-bin-"));
  const fakeCodex = join(binDir, "codex");
  const interruptSeen = join(binDir, "interrupt-seen");
  writeFileSync(fakeCodex, [
    "#!/usr/bin/env node",
    "process.on('SIGINT', () => require('node:fs').writeFileSync(process.env.PALMAGENT_FAKE_SIGNAL_FILE, 'seen'));",
    "setInterval(() => {}, 1_000);",
    "",
  ].join("\n"));
  chmodSync(fakeCodex, 0o755);

  try {
    const startedAt = Date.now();
    const result = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "scripts/adapter-live-smoke.mjs", "--", "--agent", "codex"],
        {
          cwd: new URL("../..", import.meta.url),
          env: {
            ...process.env,
            PATH: `${binDir}:${process.env.PATH ?? ""}`,
            PALMAGENT_ADAPTER_SMOKE_TIMEOUT_MS: "500",
            PALMAGENT_ADAPTER_SMOKE_FORCE_KILL_MS: "50",
            PALMAGENT_FAKE_SIGNAL_FILE: interruptSeen,
          },
          stdio: ["ignore", "ignore", "pipe"],
        },
      );
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", (code) => resolve({ code, stderr }));
    });

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /codex adapter live smoke timed out/);
    assert.equal(existsSync(interruptSeen), true, "fake CLI did not receive and ignore SIGINT");
    assert(Date.now() - startedAt < 5_000, "timeout escalation did not terminate promptly");
  } finally {
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("live smoke kills descendants holding pipes after their wrapper exits", {
  skip: process.platform === "win32",
}, async () => {
  const binDir = mkdtempSync(join(tmpdir(), "palmagent-smoke-tree-"));
  const fakeCodex = join(binDir, "codex");
  const leaderFile = join(binDir, "leader");
  const interruptFile = join(binDir, "interrupt");
  const cwdFile = join(binDir, "cwd");
  const descendant = [
    "process.on('SIGINT', () => require('node:fs').writeFileSync(process.env.PALMAGENT_FAKE_SIGNAL_FILE, 'seen'));",
    "setInterval(() => {}, 1000);",
  ].join("\n");
  writeFileSync(fakeCodex, [
    "#!/usr/bin/env node",
    "const fs = require('node:fs');",
    "fs.writeFileSync(process.env.PALMAGENT_FAKE_LEADER_FILE, String(process.pid));",
    "fs.writeFileSync(process.env.PALMAGENT_FAKE_CWD_FILE, process.cwd());",
    `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], { stdio: 'inherit' });`,
    "setInterval(() => {}, 1000);",
  ].join("\n"));
  chmodSync(fakeCodex, 0o755);

  const child = spawn(process.execPath,
    ["--import", "tsx", "scripts/adapter-live-smoke.mjs", "--agent", "codex"], {
      cwd: new URL("../..", import.meta.url),
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? ""}`,
        PALMAGENT_ADAPTER_SMOKE_TIMEOUT_MS: "1000",
        PALMAGENT_ADAPTER_SMOKE_FORCE_KILL_MS: "100",
        PALMAGENT_FAKE_LEADER_FILE: leaderFile,
        PALMAGENT_FAKE_SIGNAL_FILE: interruptFile,
        PALMAGENT_FAKE_CWD_FILE: cwdFile,
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
  let watchdog: NodeJS.Timeout | undefined;
  try {
    const result = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
      watchdog = setTimeout(() => reject(new Error("live smoke hung on descendant pipes")), 5000);
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", (code) => resolve({ code, stderr }));
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /codex adapter live smoke timed out/);
    assert.equal(existsSync(interruptFile), true, "descendant must receive and ignore SIGINT");
    assert.equal(existsSync(readFileSync(cwdFile, "utf8")), false, "smoke must remove its working directory");
  } finally {
    clearTimeout(watchdog);
    if (existsSync(leaderFile)) {
      try {
        process.kill(-Number(readFileSync(leaderFile, "utf8")), "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
    child.kill("SIGKILL");
    rmSync(binDir, { recursive: true, force: true });
  }
});

test("Claude preserves message identity and explicit progress/final boundaries", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new ClaudeSocketRunner().start(startArgs(), capture.emit, backend);
  for (const [id, reason, text] of [["m1", "tool_use", "Checking files"], ["m2", "end_turn", "Finished"]]) {
    backend.proc.emit({ type: "stream_event", event: { type: "message_start", message: { id } } });
    backend.proc.emit({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
    backend.proc.emit({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: reason } } });
    backend.proc.emit({ type: "stream_event", event: { type: "message_stop" } });
  }
  assert.deepEqual(capture.events.map(({ event }) => event.payload), [
    { text: "Checking files", messageId: "m1" },
    { subtype: "assistant_message", messageId: "m1", phase: "progress" },
    { text: "Finished", messageId: "m2" },
    { subtype: "assistant_message", messageId: "m2", phase: "final" },
  ]);
  backend.proc.exit(0);
  await handle.done;
});

test("Codex preserves supplied message phases and stable tool identities without guessing legacy phases", async () => {
  const backend = new FakeBackend();
  const capture = captureEvents();
  const handle = new CodexRunner().start(startArgs(), capture.emit, backend);
  for (const [id, phase] of [["m1", "commentary"], ["m2", "final_answer"], ["m3", undefined], ["m4", "partial_answer"], ["m5", "future_phase"]]) {
    backend.proc.emit({ type: "item.completed", item: { type: "agent_message", id, phase, text: id } });
  }
  backend.proc.emit({ type: "item.started", item: { type: "command_execution", id: "t1", command: "false", status: "in_progress" } });
  backend.proc.emit({ type: "item.completed", item: { type: "command_execution", id: "t1", command: "false", status: "failed", exit_code: 1 } });
  const data = capture.events.map(({ event }) => event.payload as Record<string, unknown>);
  assert.deepEqual(data.slice(0, 5), [
    { text: "m1", messageId: "m1", phase: "progress" },
    { text: "m2", messageId: "m2", phase: "final" },
    { text: "m3", messageId: "m3" },
    { text: "m4", messageId: "m4", phase: "partial" },
    { text: "m5", messageId: "m5" },
  ]);
  assert.equal(data[5].id, "t1");
  assert.equal(data[6].id, "t1");
  assert.equal(data[7].tool_use_id, "t1");
  assert.equal(data[7].exit_code, 1);
  backend.proc.exit(0);
  await handle.done;
});

test("Codex and Claude PR creation evidence follows their normalized call/result contracts", async () => {
  const { PrEvidence } = await import("../../src/modules/tasks/adapters/outbound/pr-evidence.js");
  const url = "https://github.com/acme/sample-app/pull/42";
  for (const agent of ["codex", "claude"] as const) {
    const backend = new FakeBackend();
    const tracker = new PrEvidence();
    const found: string[] = [];
    const runner = agent === "codex" ? new CodexRunner() : new ClaudeSocketRunner();
    const handle = runner.start(startArgs(), (raw) => found.push(...tracker.accept({ ...raw, agent })), backend);
    if (agent === "codex") {
      backend.proc.emit({ type: "item.started", item: { type: "command_execution", id: "create", command: "gh pr create", status: "in_progress", aggregated_output: "", exit_code: null } });
      backend.proc.emit({ type: "item.completed", item: { type: "command_execution", id: "read", command: "cat fixture.ts", status: "completed", aggregated_output: url, exit_code: 0 } });
      assert.deepEqual(found, []);
      backend.proc.emit({ type: "item.completed", item: { type: "command_execution", id: "create", command: "gh pr create", status: "completed", aggregated_output: url, exit_code: 0 } });
    } else {
      backend.proc.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "create", name: "Bash", input: { command: "gh pr create" } }, { type: "tool_use", id: "read", name: "Read", input: { file_path: "fixture.ts" } }] } });
      backend.proc.emit({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "read", content: url }] } });
      assert.deepEqual(found, []);
      backend.proc.emit({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "create", content: url }] } });
    }
    assert.deepEqual(found, [url]);
    backend.proc.exit(0);
    await handle.done;
  }
});

test("Codex CLI defaults use the profile and route approval decisions to the requesting tool", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs({ permission: CLI_DEFAULT_PERMISSION }), e => events.push(e), backend);
  assert.deepEqual(backend.specs[0].argv, ["app-server", "--listen", "stdio://"]);
  backend.proc.emit({ id: "initialize", result: {} });
  const { params } = writtenJson(backend.proc).at(-1);
  assert(!("sandbox" in params) && !("approvalPolicy" in params));
  backend.proc.emit({ id: 42, method: "item/commandExecution/requestApproval", params: { command: "pwd" } });
  assert.equal(events.at(-1)?.kind, "approval_request");
  assert.equal(handle.approve("approve", undefined, "41"), false);
  assert.equal(handle.approve("approve", undefined, "42"), true);
  assert.deepEqual(writtenJson(backend.proc).at(-1), { jsonrpc: "2.0", id: 42, result: { decision: "accept" } });
  assert.equal(handle.approve("approve", undefined, "42"), false);
  backend.proc.exit(0); await handle.done;
});

test("Codex interactive adapter acknowledges Send, uses the active turn, and reconstructs replay without resending", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const runner = new CodexRunner();
  const args = startArgs({ interactive: true, messageId: "initial" });
  const handle = runner.start(args, e => events.push(e), backend);
  assert.equal(backend.specs[0].argv[0], "app-server");
  backend.proc.emit({ id: "initialize", result: {} });
  backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
  backend.proc.emit({ id: "start", result: { turn: { id: "turn-1" } } });
  const sent = handle.send!("change direction", undefined, "message-1");
  const request = writtenJson(backend.proc).at(-1);
  assert.equal(request.method, "turn/steer");
  assert.equal(request.params.expectedTurnId, "turn-1");
  let resolved = false; void sent.then(() => { resolved = true; });
  await Promise.resolve(); assert.equal(resolved, false, "stdin writes are not delivery acknowledgements");
  backend.proc.emit({ id: "message:message-1", result: { turnId: "turn-1" } });
  assert.equal(await sent, "delivered");
  backend.proc.emit({ method: "item/agentMessage/delta", params: { threadId: "thread-1", itemId: "answer", delta: "Public answer" } });
  backend.proc.emit({ method: "turn/completed", params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed" } } });
  assert.equal(await handle.send!("too late", undefined, "late"), "rejected");
  backend.proc.exit(0); await handle.done;
  assert.equal(events.filter(e => e.kind === "assistant_text").length, 1);

  const replay = new FakeBackend();
  const recovered = runner.start({ ...args, reattach: true }, () => {}, replay);
  replay.proc.emit({ id: "initialize", result: {} });
  replay.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
  replay.proc.emit({ id: "start", result: { turn: { id: "turn-1" } } });
  assert.equal(replay.proc.writes.length, 0);
  assert.equal(recovered.interrupt(), true);
  assert.equal(writtenJson(replay.proc).at(-1).method, "turn/interrupt");
  replay.proc.exit(0); await recovered.done;
});

for (const status of ["stopped", "blocked", "failed", "completed"] as const) {
  test(`Codex hook ${status} preserves the correct terminal outcome on replay`, async () => {
    for (const reattach of [false, true]) {
      const backend = new FakeBackend(), events: RawEvent[] = [];
      const handle = new CodexRunner().start(startArgs({ interactive: true, resumeId: "thread-1", reattach }), e => events.push(e), backend);
      backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
      backend.proc.emit({ method: "turn/started", params: { threadId: "thread-1", turn: { id: "turn-1" } } });
      backend.proc.emit({ method: "hook/completed", params: { threadId: "other-thread", turnId: "turn-1", run: { id: "other", status: "stopped" } } });
      backend.proc.emit({ method: "hook/completed", params: { threadId: "thread-1", turnId: "turn-1", run: {
        id: "recovery", status, entries: [{ kind: "stop", text: "Context recovery could not be verified." }],
      } } });
      backend.proc.emit({ method: "turn/completed", params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed" } } });
      const result = events.find(e => e.kind === "result")!.payload as Record<string, unknown>;
      assert.equal(result.is_error, status === "stopped");
      assert.equal(events.some(e => e.kind === "error" && (e.payload as { code: string }).code === AGENT_HOOK_STOPPED), status === "stopped");
      if (status === "stopped") {
        assert.equal(result.subtype, "hook_stopped");
        assert.equal(result.providerStatus, "completed");
      }
      if (reattach) assert.equal(backend.proc.writes.length, 0, "recovery must not resend input");
      backend.proc.exit(0); await handle.done;
    }
  });
}

test("Claude interactive Send waits for interruption and echoed input; Stop wins before delivery", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new ClaudeSocketRunner().start(startArgs({ interactive: true }), e => events.push(e), backend);
  const sent = handle.send!("new instruction", undefined, "message-1");
  assert.equal(writtenJson(backend.proc).at(-1).request.subtype, "interrupt");
  await delay(280);
  assert.equal(writtenJson(backend.proc).at(-1).type, "control_request", "a fixed timer must not deliver the prompt");
  backend.proc.emit({ type: "result", is_error: true });
  assert.equal(writtenJson(backend.proc).at(-1).uuid, "message-1");
  backend.proc.emit({ type: "user", uuid: "message-1", message: { role: "user", content: [{ type: "text", text: "new instruction" }] } });
  assert.equal(await sent, "delivered");
  const cancelled = handle.send!("must not arrive", undefined, "message-2");
  handle.interrupt(); assert.equal(await cancelled, "rejected");
  backend.proc.emit({ type: "result", is_error: true });
  assert.equal(writtenJson(backend.proc).some(m => m.uuid === "message-2"), false);
  backend.proc.exit(0); await handle.done;
});

for (const rpcId of [17, "17"]) test(`Codex questions retain ${typeof rpcId} RPC ids and distinct question ids`, async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs({ interactive: true }), e => events.push(e), backend);
  backend.proc.emit({ id: "start", result: { turn: { id: "turn-1" } } });
  const before = backend.proc.writes.length;
  backend.proc.emit({ id: rpcId, method: "item/tool/requestUserInput", params: { questions: [
    { id: "first", header: "First", question: "Choose", options: [{ label: "Yes", description: "Proceed" }] },
    { id: "second", header: "Second", question: "Choose", options: null },
  ] } });
  assert.equal(backend.proc.writes.length, before, "questions must not be auto-answered");
  const pending = events.find(e => e.kind === "question")!.payload as QuestionRequest;
  assert.equal(pending.requestId, JSON.stringify(rpcId));
  assert.deepEqual(pending.questions[1].options, []);
  assert.equal(await handle.answer({ requestId: pending.requestId, answers: [{ question: "Choose", selected: ["Yes"] }] }), false);
  const request = { requestId: pending.requestId, answers: [
    { questionId: "first", question: "Choose", selected: ["Yes"] },
    { questionId: "second", question: "Choose", selected: [], notes: "Custom answer" },
  ] };
  const write = backend.proc.writeStdin.bind(backend.proc);
  backend.proc.writeStdin = () => false;
  assert.equal(await handle.answer(request), false);
  backend.proc.writeStdin = write;
  assert.equal(await handle.answer(request), true, "a failed write keeps the pending request");
  assert.deepEqual(writtenJson(backend.proc).at(-1), { jsonrpc: "2.0", id: rpcId,
    result: { answers: { first: { answers: ["Yes"] }, second: { answers: ["Custom answer"] } } } });
  assert.equal(await handle.answer(request), false, "answers cannot be sent twice");
  backend.proc.exit(0); await handle.done;
});

test("Codex async questions register once and require a confirmed reply on the active turn", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs({ taskId: "pinky-worker-test", ephemeral: true }), e => events.push(e), backend);
  const emit = (method: string, params: object) => backend.proc.emit({ method, params: { threadId: "thread", turnId: "turn", ...params } });
  backend.proc.emit({ id: "session", result: { thread: { id: "thread", ephemeral: true } } });
  const schema = writtenJson(backend.proc).find(row => row.method === "turn/start").params.outputSchema;
  assert.deepEqual(schema.properties.pinkyReport.enum, [2]);
  assert.ok(schema.required.includes("warnings"));
  emit("turn/started", { turn: { id: "turn" } });
  const item = { type: "agentMessage", id: "call", delivery: "async", phase: "final_answer", text: "Choose",
    questions: [{ title: "Choose", options: ["A", "B"] }, { title: "Why?", options: null }] };
  emit("item/completed", { item: { ...item, id: "notice", questions: null } });
  emit("item/completed", { item, turnId: "old" });
  assert.ok(!events.some(e => e.kind === "question"));
  emit("item/started", { item });
  emit("item/agentMessage/delta", { itemId: item.id, delta: item.text });
  emit("item/completed", { item });
  emit("item/completed", { item });
  const questions = events.filter(e => e.kind === "question");
  assert.equal(questions.length, 1);
  assert.ok(!events.some(e => e.kind === "assistant_text" || e.kind === "status" && (e.payload as { messageId?: string }).messageId === item.id));
  const pending = questions[0].payload;
  const [first, second] = pending.questions;
  assert.deepEqual(first.options, [{ label: "A" }, { label: "B" }]);
  assert.deepEqual(second.options, []);
  const reply = { requestId: pending.requestId, answers: [
    { question: first.question, questionId: first.id, selected: ["B"] },
    { question: second.question, questionId: second.id, selected: [], notes: "Fits better" },
  ] };
  const failed = handle.answer(reply);
  const sent = writtenJson(backend.proc).at(-1);
  assert.equal(sent.method, "turn/steer");
  assert.equal(sent.params.threadId, "thread");
  assert.equal(sent.params.expectedTurnId, "turn");
  assert.match(sent.params.input[0].text, /Choose.*B/s);
  assert.match(sent.params.input[0].text, /Why\?.*Fits better/s);
  assert.equal(await handle.answer(reply), false);
  backend.proc.emit({ id: sent.id, error: { message: "rejected" } });
  assert.equal(await failed, false);
  const retry = handle.answer(reply);
  const next = writtenJson(backend.proc).at(-1);
  assert.notEqual(next.id, sent.id);
  backend.proc.emit({ id: next.id, result: { turnId: "turn" } });
  assert.equal(await retry, true);
  emit("item/completed", { item });
  assert.equal(await handle.answer(reply), false);
  assert.equal(events.filter(e => e.kind === "question").length, 1);
  backend.proc.exit(0); await handle.done;
});

test("Codex replay keeps only the outstanding async question and never retries an uncertain answer", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const pendingInput = { requestId: "async:open", questions: [{ id: "0", question: "Continue?", options: [] }] };
  const handle = new CodexRunner().start(startArgs({ interactive: true, reattach: true, resumeId: "thread",
    resumeFromSeq: 3, pendingInput }), e => events.push(e), backend);
  backend.proc.emit({ method: "turn/started", params: { turn: { id: "turn" } } });
  for (const id of ["old", "open"]) backend.proc.emit({ method: "item/completed", params: { turnId: "turn",
    item: { type: "agentMessage", id, delivery: "async", questions: [{ title: "Continue?" }] } } });
  assert.ok(!events.some(e => e.kind === "question"));
  assert.equal(await handle.answer({ requestId: "async:old", answers: [] }), false);
  const skip = { requestId: pendingInput.requestId, answers: [] };
  const sent = handle.answer(skip);
  const [rpc] = writtenJson(backend.proc);
  assert.match(rpc.params.input[0].text, /skipped.*Continue/s);
  backend.proc.emit({ id: rpc.id, result: { turnId: "different" } });
  await assert.rejects(Promise.resolve(sent), /did not confirm/);
  assert.equal(await handle.answer(skip), false);
  backend.proc.exit(0); await handle.done;
});

test("Codex restores only the pending question, supports Skip, and clears resolved requests", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const pendingInput: QuestionRequest = { requestId: '"current"', questions: [{ id: "choice", question: "Continue?", options: [] }] };
  const handle = new CodexRunner().start(startArgs({ interactive: true, reattach: true, resumeFromSeq: 2, pendingInput }), e => events.push(e), backend);
  for (const id of ["old", "current"]) backend.proc.emit({ id, method: "item/tool/requestUserInput", params: { questions: pendingInput.questions } });
  assert.equal(backend.proc.writes.length, 0);
  assert.equal(events.length, 0);
  assert.equal(await handle.answer({ requestId: '"old"', answers: [] }), false);
  assert.equal(await handle.answer({ requestId: pendingInput.requestId, answers: [] }), true);
  assert.deepEqual(writtenJson(backend.proc).at(-1), { jsonrpc: "2.0", id: "current", result: { answers: {} } });
  backend.proc.emit({ id: "next", method: "item/tool/requestUserInput", params: { questions: pendingInput.questions } });
  backend.proc.emit({ method: "serverRequest/resolved", params: { requestId: "next" } });
  assert.equal(await handle.answer({ requestId: '"next"', answers: [] }), false);
  assert.equal((events.at(-1)?.payload as { subtype: string }).subtype, "input_resolved");
  backend.proc.exit(0); await handle.done;
});

test("temporary Codex turns withhold user input until thread isolation is confirmed", async () => {
  for (const ephemeral of [true, false, undefined]) {
    const backend = new FakeBackend(), capture = captureEvents();
    const handle = new CodexRunner().start(startArgs({ ephemeral: true }), capture.emit, backend);
    backend.proc.emit({ id: "initialize", result: {} });
    const messages = () => backend.proc.writes.map(line => JSON.parse(line));
    assert.equal(messages().find(m => m.method === "thread/start").params.ephemeral, true);
    backend.proc.emit({ id: "session", result: { thread: { id: "temporary", ephemeral } } });
    assert.equal(messages().some(m => m.method === "turn/start"), ephemeral === true);
    assert.equal(capture.events.some(e => e.event.kind === "error"), ephemeral !== true);
    backend.proc.exit(0);
    await handle.done;
  }
});

test("Codex App Server retains successful PR creation evidence", async () => {
  const { PrEvidence } = await import("../../src/modules/tasks/adapters/outbound/pr-evidence.js");
  const tracker = new PrEvidence(), found: string[] = [], backend = new FakeBackend();
  const handle = new CodexRunner().start(startArgs({ interactive: true }), e => found.push(...tracker.accept({ ...e, agent: "codex" })), backend);
  backend.proc.emit({ id: "initialize", result: {} });
  backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
  backend.proc.emit({ id: "start", result: { turn: { id: "turn-1" } } });
  backend.proc.emit({ method: "item/started", params: { threadId: "thread-1", item: { id: "create", type: "commandExecution", command: "gh pr create --title Example --body Example" } } });
  backend.proc.emit({ method: "item/completed", params: { threadId: "thread-1", item: { id: "create", type: "commandExecution", exitCode: 0, aggregatedOutput: "https://github.com/acme/sample-app/pull/42" } } });
  assert.deepEqual(found, ["https://github.com/acme/sample-app/pull/42"]);
  backend.proc.exit(0); await handle.done;
});

test("explicit skills reach native initial and mid-turn inputs for both adapters", async () => {
  const skills = [{ id: "fixture-skill", name: "palmagent:doctor", source: "palmagent", pluginId: "palmagent@palmagent", path: "/plugins/palmagent/skills/doctor/SKILL.md" }];
  for (const agent of ["codex", "claude"] as const) {
    const backend = new FakeBackend();
    const runner = agent === "codex" ? new CodexRunner() : new ClaudeSocketRunner();
    const handle = runner.start(startArgs({ interactive: true, skills }), () => {}, backend);
    if (agent === "codex") {
      backend.proc.emit({ id: "initialize", result: {} });
      backend.proc.emit({ id: "session", result: { thread: { id: "thread" } } });
      const skill = { type: "skill", name: skills[0].name, path: skills[0].path };
      assert.deepEqual(writtenJson(backend.proc).at(-1).params.input, [
        { type: "text", text: "$palmagent:doctor\ncontract prompt", text_elements: [] }, skill,
      ]);
      backend.proc.emit({ id: "start", result: { turn: { id: "turn" } } });
      const sent = handle.send!("Check again", undefined, "skill-message", skills);
      assert.deepEqual(writtenJson(backend.proc).at(-1).params.input, [
        { type: "text", text: "$palmagent:doctor\nCheck again", text_elements: [] }, skill,
      ]);
      backend.proc.emit({ id: "message:skill-message", result: { turnId: "turn" } });
      assert.equal(await sent, "delivered");
    } else {
      assert.equal(writtenJson(backend.proc).at(-1).message.content[0].text, "/palmagent:doctor contract prompt");
      const sent = handle.send!("Check again", undefined, "skill-message", skills);
      backend.proc.emit({ type: "result", is_error: true });
      assert.equal(writtenJson(backend.proc).at(-1).message.content[0].text, "/palmagent:doctor Check again");
      backend.proc.emit({ type: "user", uuid: "skill-message", message: { role: "user", content: [{ type: "text", text: "/palmagent:doctor Check again" }] } });
      assert.equal(await sent, "delivered");
    }
    backend.proc.exit(0); await handle.done;
  }
});


test("headless Codex receives sampled frames as image files and cleans them after the turn", async () => {
  const backend = new FakeBackend();
  const images = [{ mediaType: "image/png", data: Buffer.from("first-frame").toString("base64") }, { mediaType: "image/jpeg", data: Buffer.from("last-frame").toString("base64") }];
  const handle = new CodexRunner().start(startArgs({ images: [{ mediaType: "video/webm", data: "not-forwarded", video: { duration: 4,
    frames: images.map((image, index) => ({ timestamp: index * 3, image })) } }] }), () => {}, backend);
  const argv = backend.specs[0].argv, paths = argv.flatMap((value, index) => value === "-i" ? [argv[index + 1]] : []);
  assert.equal(paths.length, 2);
  assert.deepEqual(paths.map(path => readFileSync(path).toString()), ["first-frame", "last-frame"]);
  assert.match(argv[1], /0.00s, 3.00s/);
  assert.match(argv[1], /audio and motion between frames are not included/);
  assert(!argv.includes("not-forwarded"));
  backend.proc.emit({ type: "turn.completed", usage: {} }); backend.proc.exit(0); await handle.done;
  assert(paths.every(path => !existsSync(path)));
});

test("Claude SDK context pairs the last main response with its own model window", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new ClaudeSocketRunner().start(startArgs({ interactive: true }), event => events.push(event), backend);
  const assistant = (model: string, input: number, parent: string | null = null) => backend.proc.emit({
    type: "assistant", parent_tool_use_id: parent, message: { model, content: [], usage: {
      input_tokens: input, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 4,
    } },
  });
  assistant("fixture", 200);
  assistant("fixture", 10);
  assistant("worker", 1234, "child-tool");
  assistant("<synthetic>", 0);
  backend.proc.emit({ type: "result", subtype: "success", usage: { input_tokens: 90000 },
    modelUsage: { worker: { contextWindow: 8000 }, "fixture[1m]": { contextWindow: 1000000 } } });
  assert.deepEqual(events.find(event => eventSubtype(event) === "context_usage")?.payload,
    { subtype: "context_usage", usedTokens: 64, windowTokens: 1000000 });
  backend.proc.exit(0); await handle.done;
});

test("Claude compacts the resumed session only after a manual boundary and successful result", async () => {
  const args = startArgs({ operation: "compact", interactive: true, resumeId: "session", providerHome: "/fixture/profile" });
  for (const outcome of ["completed", "too-short", "provider-error", "replay"] as const) {
    const backend = new FakeBackend(), events: RawEvent[] = [];
    const replay = outcome === "replay";
    const handle = new ClaudeSocketRunner().start({ ...args, reattach: replay, resumeFromSeq: replay ? 1 : undefined }, e => events.push(e), backend);
    if (replay) {
      assert.equal(backend.specs.length, 0);
      assert.equal(backend.proc.writes.length, 0);
    } else {
      assert.deepEqual(backend.specs[0].argv.slice(-2), ["--resume", "session"]);
      assert.equal(backend.specs[0].env?.CLAUDE_CONFIG_DIR, args.providerHome);
      assert.deepEqual(writtenJson(backend.proc), [buildClaudeUserMessage("/compact")]);
    }
    assert.equal(await handle.send!("pending message", undefined, "m"), "rejected");
    assert.equal(handle.steer("another message"), false);
    backend.proc.emit({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: outcome === "too-short" ? "auto" : "manual" } });
    backend.proc.emit({ type: "user", uuid: "summary", message: { role: "user", content: [{ type: "text", text: "Summary" }] } });
    assert.equal(events.some(e => eventSubtype(e) === "message_delivered"), false);
    backend.proc.emit({ type: "result", subtype: "success", is_error: outcome === "provider-error",
      result: outcome === "too-short" ? "Not enough messages to compact." : outcome === "provider-error" ? "Provider unavailable" : "" });
    const failed = outcome === "provider-error" || outcome === "too-short";
    assert.equal((events.at(-1)?.payload as { is_error?: boolean }).is_error, failed);
    if (failed) assert.deepEqual(events.find(e => e.kind === "error")?.payload,
      { message: outcome === "too-short" ? "Not enough messages to compact." : "Provider unavailable" });
    assert.equal(backend.proc.closeCount, 1);
    backend.proc.exit(0); await handle.done;
  }
});

for (const outcome of ["completed", "missing-item", "rejected", "interrupted"] as const) {
  test(`Codex context compaction: ${outcome}, acknowledgement is not completion`, async () => {
    const backend = new FakeBackend(), events: RawEvent[] = [];
    const args = startArgs({ operation: "compact", interactive: true, resumeId: "thread-1" });
    const runner = new CodexRunner();
    const handle = runner.start(args, e => events.push(e), backend);
    backend.proc.emit({ id: "initialize", result: {} });
    backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
    const requests = writtenJson(backend.proc);
    assert.equal(requests.some(r => r.method === "turn/start"), false);
    assert.deepEqual(requests.at(-1).params, { threadId: "thread-1" });
    assert.equal(requests.at(-1).method, "thread/compact/start");
    if (outcome === "rejected") backend.proc.emit({ id: "compact", error: { message: "Compaction is unavailable" } });
    else {
      backend.proc.emit({ id: "compact", result: {} });
      assert.equal(events.some(e => e.kind === "result"), false);
      assert.equal(backend.proc.closeCount, 0);
      backend.proc.emit({ method: "turn/started", params: { threadId: "thread-1", turn: { id: "compact-turn" } } });
      assert.equal(await handle.send!("No steer during compaction", undefined, "m"), "rejected");
      if (outcome === "completed") backend.proc.emit({ method: "item/completed", params: { threadId: "thread-1", item: { id: "c", type: "contextCompaction" } } });
      backend.proc.emit({ method: "turn/completed", params: { threadId: "thread-1", turn: { id: "compact-turn", status: outcome === "interrupted" ? "interrupted" : "completed" } } });
    }
    backend.proc.exit(0); await handle.done;
    const results = events.filter(e => e.kind === "result");
    if (outcome === "rejected") assert(events.some(e => e.kind === "error"));
    else assert.equal((results[0].payload as { is_error: boolean }).is_error, outcome !== "completed");
    const replay = new FakeBackend();
    const recovered = runner.start({ ...args, reattach: true }, () => {}, replay);
    replay.proc.emit({ id: "initialize", result: {} });
    replay.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
    replay.proc.emit({ id: "compact", result: {} });
    assert.equal(replay.proc.writes.length, 0, "restart must not issue another compaction");
    replay.proc.exit(0); await recovered.done;
  });
}


test("Codex forwards context capacity and invalidates the last reading when compaction starts", async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs({ interactive: true, resumeId: "thread-1" }), e => events.push(e), backend);
  backend.proc.emit({ id: "initialize", result: {} });
  backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
  const usage = { last: { totalTokens: 84000, inputTokens: 83000, cachedInputTokens: 80000, outputTokens: 1000 }, modelContextWindow: 200000 };
  backend.proc.emit({ method: "thread/tokenUsage/updated", params: { threadId: "other-thread", tokenUsage: usage } });
  assert.equal(events.some(e => eventSubtype(e) === "usage"), false);
  backend.proc.emit({ method: "thread/tokenUsage/updated", params: { threadId: "thread-1", tokenUsage: usage } });
  assert.deepEqual(events.find(e => eventSubtype(e) === "usage")?.payload, { subtype: "usage", usage });
  backend.proc.emit({ method: "item/started", params: { threadId: "thread-1", item: { type: "contextCompaction" } } });
  assert.equal(events.filter(e => eventSubtype(e) === "context_compaction_started").length, 1);
  backend.proc.exit(0); await handle.done;
});

for (const reattach of [false, true]) test(`Codex emits known phases before text and preserves an active turn (reattach=${reattach})`, async () => {
  const backend = new FakeBackend(), events: RawEvent[] = [];
  const handle = new CodexRunner().start(startArgs({ interactive: true, reattach }), e => events.push(e), backend);
  backend.proc.emit({ id: "initialize", result: {} });
  backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
  backend.proc.emit({ method: "turn/started", params: { threadId: "thread-1", turn: { id: "turn-1" } } });
  for (const [id, phase] of [["progress", "commentary"], ["partial", "partial_answer"], ["unknown", "future_phase"]]) {
    const start = events.length;
    backend.proc.emit({ method: "item/started", params: { threadId: "thread-1", item: { type: "agentMessage", id, phase } } });
    backend.proc.emit({ method: "item/agentMessage/delta", params: { threadId: "thread-1", itemId: id, delta: "Readable answer" } });
    if (id === "unknown") assert.equal(events[start].kind, "assistant_text");
    else assert.deepEqual(events[start].payload, { subtype: "assistant_message", messageId: id, phase: id });
    backend.proc.emit({ method: "item/completed", params: { threadId: "thread-1", item: { type: "agentMessage", id, phase } } });
  }
  assert.equal(events.filter(e => e.kind === "assistant_text").length, 3);
  assert.ok(events.some(e => e.kind === "status" && (e.payload as any).phase === "partial"));
  assert.equal(events.filter(e => e.kind === "result").length, 0);
  assert.equal(handle.interrupt(), true, "a partial answer must leave the turn active and stoppable");
  backend.proc.emit({ method: "turn/completed", params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed" } } });
  assert.equal(events.filter(e => e.kind === "result").length, 1);
  backend.proc.exit(0); await handle.done;
});

for (const agent of ["claude", "codex"] as const) test(`${agent} receives local files on initial and live messages, retaining bytes through reattach`, async () => {
  const backend = new FakeBackend();
  const file = { mediaType: "application/octet-stream", data: Buffer.from("file body").toString("base64"), file: { name: "n".repeat(251) + ".txt" } };
  const args = startArgs({ taskId: `file-${agent}`, interactive: true, images: [file] });
  const handle = getRunner(agent).start(args, () => {}, backend);
  if (agent === "codex") {
    backend.proc.emit({ id: "initialize", result: {} });
    backend.proc.emit({ id: "session", result: { thread: { id: "thread-1" } } });
    backend.proc.emit({ id: "start", result: { turn: { id: "turn-1" } } });
  }
  const textOf = (proc: FakeProc) => {
    const message = writtenJson(proc).slice().reverse().find((value: any) => agent === "claude" ? value.type === "user" : ["turn/start", "turn/steer"].includes(value.method));
    const blocks = agent === "claude" ? message.message.content : message.params.input;
    assert(!blocks.some((block: any) => block.type === "image"));
    return blocks.find((block: any) => block.type === "text").text as string;
  };
  const pathOf = (text: string) => JSON.parse(text.split("\n\n").at(-1)!.replace(/^.* bytes\): /, "")) as string;
  const path = pathOf(textOf(backend.proc));
  assert.equal(readFileSync(path, "utf8"), "file body");
  const second = { ...file, data: Buffer.from("updated body").toString("base64") };
  const sent = handle.send!("Read this too", [second], "file-send");
  if (agent === "claude") {
    // Claude interrupts and waits for the preceding result before writing a live message.
    backend.proc.emit({ type: "result", subtype: "success", session_id: "session-1", result: "done" });
  }
  const secondPath = pathOf(textOf(backend.proc));
  assert.notEqual(secondPath, path);
  assert.equal(readFileSync(secondPath, "utf8"), "updated body");
  if (agent === "codex") backend.proc.emit({ id: "message:file-send", result: {} });
  else backend.proc.emit({ type: "user", uuid: "file-send", message: { role: "user", content: [] } });
  assert.equal(await sent, "delivered");
  const disconnected: ProcessBackend = { start() { throw new Error("Must not start another provider"); }, attach() { return undefined; } };
  const unavailable = getRunner(agent).start({ ...args, reattach: true }, () => {}, disconnected);
  await unavailable.done;
  assert.equal(readFileSync(path, "utf8"), "file body");
  assert.equal(readFileSync(secondPath, "utf8"), "updated body");
  const replay = new FakeBackend();
  const recovered = getRunner(agent).start({ ...args, reattach: true }, () => {}, replay);
  assert.deepEqual(replay.proc.writes, []);
  assert.equal(readFileSync(path, "utf8"), "file body");
  assert.equal(readFileSync(secondPath, "utf8"), "updated body");
  replay.proc.exit(0); await recovered.done;
  backend.proc.exit(0); await handle.done;
  assert(!existsSync(path)); assert(!existsSync(secondPath));
  assert.equal(await handle.send!("Too late", [file], "late"), "rejected");
  assert(!existsSync(path));
});

test("Codex exec receives general files through prompt paths, never image flags", async () => {
  const backend = new FakeBackend();
  const file = { mediaType: "application/octet-stream", data: "", file: { name: "empty.txt" } };
  const handle = getRunner("codex").start(startArgs({ taskId: "file-exec", images: [file] }), () => {}, backend);
  const argv = backend.specs[0].argv;
  assert(!argv.includes("-i"));
  const path = JSON.parse(argv[1].split("\n\n").at(-1)!.replace(/^.* bytes\): /, ""));
  assert.equal(readFileSync(path).length, 0);
  backend.proc.exit(0); await handle.done;
  assert(!existsSync(path));
});

test("an uncertain launch retains staged files until a recovered provider exits", async () => {
  let path = "";
  const args = startArgs({ taskId: "file-launch-uncertain", images: [{ mediaType: "application/octet-stream", data: "aGk=", file: { name: "note.txt" } }] });
  const backend: ProcessBackend = {
    start(spec) {
      path = JSON.parse(spec.argv[1].split("\n\n").at(-1)!.replace(/^.* bytes\): /, ""));
      throw new Error("Launch outcome unknown");
    },
    attach() { return undefined; },
  };
  assert.throws(() => getRunner("codex").start(args, () => {}, backend), /unknown/);
  assert.equal(readFileSync(path, "utf8"), "hi");
  const replay = new FakeBackend();
  const handle = getRunner("codex").start({ ...args, reattach: true }, () => {}, replay);
  replay.proc.exit(0); await handle.done;
  assert(!existsSync(path));
});
