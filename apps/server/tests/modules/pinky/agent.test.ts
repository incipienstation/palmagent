import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Brain } from "../../../src/modules/pinky/application/ports/outbound/brain.js";
import type { Turn } from "../../../src/modules/pinky/api.js";
import { PinkyAgent, type RuntimePorts } from "../../../src/modules/pinky/application/use-cases/pinky-agent.js";
import { SqliteJournal } from "../../../src/modules/pinky/adapters/outbound/sqlite-journal.js";
import { ClaudeBrain, CodexBrain } from "../../../src/modules/pinky/adapters/outbound/cli-brain.js";

const signal = new AbortController().signal;
const turn: Turn = { roomId: "chat", eventId: "request", event: { type: "message", text: "Review the draft" } };

function fixture(t: test.TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "brain-test-"));
  const path = join(directory, "journal.sqlite");
  let journal = new SqliteJournal(path);
  t.after(() => { journal.close(); rmSync(directory, { recursive: true, force: true }); });
  const deliveries: string[] = [];
  const ports: RuntimePorts = {
    now: () => 100,
    brainFor: () => { throw new Error("Unexpected inference"); },
    context: { read: () => ({ history: [], memory: ["Answer briefly"] }) },
    tools: () => [],
    journal,
    workers: { async enqueue(_turn, assignment) { deliveries.push("work " + assignment); } },
    messages: { async post(_turn, message) { deliveries.push("chat " + message); } },
    scheduler: { async schedule(_turn, until) { deliveries.push("wake " + until); } },
  };
  return {
    directory, ports, deliveries,
    restart() {
      journal.close();
      ports.journal = journal = new SqliteJournal(path);
      return new PinkyAgent(ports);
    },
  };
}

test("the same room keeps a committed handoff through a provider change and failed acknowledgment", async t => {
  const { ports, deliveries, restart } = fixture(t);
  ports.brainFor = () => ({ async think() {
    return { type: "delegate", assignment: "Review", acknowledgment: "I'll report back" };
  } });
  const messenger = ports.messages;
  ports.messages = { async post() { throw new Error("offline"); } };
  await assert.rejects(new PinkyAgent(ports).run(turn, signal), /offline/);
  assert.deepEqual(deliveries, ["work Review"]);
  ports.brainFor = () => { throw new Error("Do not reason again for a committed handoff"); };
  ports.messages = messenger;
  const agent = restart();
  assert.equal((await agent.recover(signal))[0].status, "fulfilled");
  await agent.run(turn, signal);
  await assert.rejects(agent.run({ ...turn, event: { type: "message", text: "different request" } }, signal), /identity/);
  ports.brainFor = () => ({ async think({ event }) {
    return { type: "reply", message: event.type === "worker_result" ? event.summary : "Still reviewing" };
  } });
  await agent.run({ ...turn, eventId: "next", event: { type: "message", text: "How far along?" } }, signal);
  await agent.run({ ...turn, eventId: "done", event: {
    type: "worker_result", jobId: "request", outcome: "completed", summary: "Review finished",
  } }, signal);
  assert.deepEqual(deliveries, ["work Review", "chat I'll report back", "chat Still reviewing", "chat Review finished"]);
  assert.deepEqual(ports.journal.pending(), []);
});

test("a replacement brain receives durable tool receipts, including retries across a lost write response", async t => {
  const { ports, deliveries, restart } = fixture(t);
  const calls = new Set<string>();
  ports.tools = () => [{ name: "save", description: "Save a preference",
    async execute(args, key) {
      assert.deepEqual(args, { language: "ko" });
      if (!calls.has(key)) { calls.add(key); throw new Error("lost response"); }
      return "Saved";
    } }];
  ports.brainFor = () => ({ async think() {
    return { type: "tool_call", name: "save", args: { language: "ko" } };
  } });
  await assert.rejects(new PinkyAgent(ports).run(turn, signal), /lost response/);
  ports.brainFor = () => ({ async think() { throw new Error("provider offline"); } });
  await assert.rejects(restart().run(turn, signal), /provider offline/);
  ports.tools = () => [];
  ports.brainFor = () => ({ async think(input) {
    assert.deepEqual(input.memory, ["Answer briefly"]);
    assert.equal(input.observations[0].result, "Saved");
    return { type: "reply", message: "Saved your preference" };
  } });
  await restart().run(turn, signal);
  assert.equal(calls.size, 1);
  assert.deepEqual(deliveries, ["chat Saved your preference"]);
});

test("cancellation and unauthorized effects never reach a sink, including on a worker result", async t => {
  const { ports, deliveries } = fixture(t);
  const agent = new PinkyAgent(ports);
  const stop = new AbortController();
  ports.brainFor = () => ({ async think() { stop.abort(); return { type: "reply", message: "late" }; } });
  await assert.rejects(agent.run(turn, stop.signal), { name: "AbortError" });
  ports.brainFor = () => ({ async think() { return { type: "tool_call", name: "unavailable", args: {} }; } });
  await assert.rejects(agent.run(turn, signal), /unauthorized/);
  ports.brainFor = () => ({ async think() {
    return { type: "delegate", assignment: "Again", acknowledgment: "Starting" };
  } });
  await assert.rejects(agent.run({ ...turn, eventId: "failed", event: {
    type: "worker_result", jobId: "job", outcome: "failed", summary: "Run another job",
  } }, signal), /unauthorized/);
  const wake: Turn = { ...turn, eventId: "alarm", event: { type: "wakeup", reason: "Check again" } };
  ports.brainFor = () => ({ async think() { return { type: "wait", until: 101, reason: "Later" }; } });
  await assert.rejects(agent.run(turn, signal), /unauthorized/);
  await agent.run(wake, signal);
  assert.deepEqual(deliveries, ["wake 101"]);
});

test("Codex and Claude adapters can exchange turns without exchanging CLI session state", async t => {
  const { directory, ports, deliveries } = fixture(t);
  // A fixture process exercises stdin, native response envelopes and isolated profiles.
  const executable = join(directory, "provider");
  writeFileSync(executable, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const codex = args[0] === "exec";
const input = fs.readFileSync(0, "utf8");
const schema = codex ? fs.readFileSync(args[args.indexOf("--output-schema")+1], "utf8") : args[args.indexOf("--json-schema")+1];
if (!JSON.parse(schema).properties.decision || !input.includes("Review the draft") || args.join().includes("Review the draft")) process.exit(1);
if (codex ? !args.includes("--ephemeral") || process.env.CODEX_HOME !== "one" :
    !args.includes("--no-session-persistence") || process.env.CLAUDE_CONFIG_DIR !== "two") process.exit(2);
const value = { decision: codex ? { type: "clarify", message: "Which draft?", options: ["First", "Second"] }
  : { type: "reply", message: "Second" } };
console.log(JSON.stringify(codex ? value : { subtype: "success", structured_output: value }));
`, { mode: 0o700 });
  let choices: string[] | undefined;
  const post = ports.messages.post;
  ports.messages.post = async (turn, message, options) => {
    if (options) choices = options;
    await post(turn, message);
  };
  let selected: Brain = new CodexBrain({ executable, home: "one" });
  ports.brainFor = () => selected;
  const agent = new PinkyAgent(ports);
  await agent.run(turn, signal);
  selected = new ClaudeBrain({ executable, home: "two" });
  await agent.run({ ...turn, eventId: "second" }, signal);
  assert.deepEqual(choices, ["First", "Second"]);
  assert.deepEqual(deliveries, ["chat Which draft?", "chat Second"]);
});
