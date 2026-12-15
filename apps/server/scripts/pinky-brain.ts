// Developer preview. Only inference is live. Print proposed effects without
// connecting to an installed Palmagent instance, workers or notifications.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { findAgentExecutable } from "../src/modules/agents/adapters/outbound/agent-installations.js";
import { CodexBrain, ClaudeBrain } from "../src/modules/pinky/adapters/outbound/cli-brain.js";
import { SqliteJournal } from "../src/modules/pinky/adapters/outbound/sqlite-journal.js";
import { PinkyAgent } from "../src/modules/pinky/application/use-cases/pinky-agent.js";

const adapters = { codex: CodexBrain, claude: ClaudeBrain };
const selected = process.argv.slice(2).map(name => {
  if (name !== "codex" && name !== "claude") throw new Error("Choose codex or claude");
  const executable = findAgentExecutable(name);
  if (!executable) throw new Error("Selected CLI unavailable");
  return new adapters[name]({ executable });
});
if (!selected.length) throw new Error("Pass the CLI names in turn order");
const directory = mkdtempSync(join(tmpdir(), "pinky-preview-"));
const journal = new SqliteJournal(join(directory, "preview.sqlite"));
const history: { role: "user" | "assistant"; text: string }[] = [];
let index = 0;
const agent = new PinkyAgent({
  brainFor: () => selected[index % selected.length],
  context: { read: () => ({ history: history.slice(-12), memory: [] }) },
  tools: () => [], now: Date.now, journal,
  workers: { async enqueue() {} },
  scheduler: { async schedule() {} },
  messages: { async post(turn, message) {
    if (turn.event.type === "message") history.push({ role: "user", text: turn.event.text });
    history.push({ role: "assistant", text: message });
  } },
});
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
const lines = createInterface({ input: process.stdin, signal: controller.signal });
try {
  for await (const text of lines) {
    if (!text.trim()) continue;
    const proposal = await agent.run({
      roomId: "preview", eventId: String(index), event: { type: "message", text },
    }, controller.signal);
    console.log(JSON.stringify({ preview: true, proposal }));
    index++;
  }
} finally {
  lines.close();
  journal.close();
  rmSync(directory, { recursive: true, force: true });
}
