import { readSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";
import { ExecutionIdSchema } from "@palmagent/shared/executions";
import { startBrain } from "../composition/pinky-brain.js";
import { createTelemetry } from "../composition/telemetry.js";
import { goApiBinary } from "../platform/process/go-api.js";
import { ExecutionStore } from "../modules/agents/adapters/outbound/execution-store.js";
import { applyExecutionCommand } from "../modules/agents/adapters/outbound/execution-commands.js";
import { useAcpHost } from "../modules/agents/adapters/outbound/acp-process.js";
import { InProcessBackend } from "../modules/agents/adapters/outbound/inproc-backend.js";
import type { RawEvent } from "../modules/agents/domain/execution.js";

// The host is the sole journal writer. The adapter reads only the input and
// claimed command bodies, including their private file-backed attachments.
const directory = process.argv[2], id = ExecutionIdSchema.parse(process.argv[3]);
const store = new ExecutionStore(directory, true);
const record = store.get(id);
const binary = goApiBinary(record.release);
useAcpHost(binary);
const telemetry = createTelemetry("palmagent.execution", () => 1);
telemetry.producer.start();
const backend = new InProcessBackend();
function send(frame: object) {
  const data = Buffer.from(JSON.stringify(frame) + "\n");
  let offset = 0;
  while (offset < data.length) offset += writeSync(3, data, offset, data.length - offset);
}
function read(size: number) {
  if (size > 64 * 1024 * 1024) throw new Error("Oversized worker receipt");
  const bytes = Buffer.allocUnsafe(size);
  let offset = 0;
  while (offset < size) {
    const count = readSync(4, bytes, offset, size - offset, null);
    if (!count) throw new Error("Execution host disconnected");
    offset += count;
  }
  return bytes;
}
function assistant(pinky: object) {
  send({ kind: "assistant", pinky });
  const reply = JSON.parse(read(read(4).readUInt32BE()).toString("utf8"));
  if (!reply.ok) throw new Error("Worker journal unavailable");
  return reply.value;
}
let stopping = false;
const emit = (event: RawEvent) => { if (!stopping) send({ kind: "event", event }); };
const args = { ...record.args,
  ...(record.args.pinkyTool && { pinkyTool: { ...record.args.pinkyTool, journalDirectory: directory, journalBinary: binary } }),
  skills: record.skills, ephemeral: record.ephemeral };
let lost = true;
try {
  const launched = telemetry.producer.beginOperation("execution.start", 1);
  const handle = args.pinkyTool?.brain ? startBrain(args.agent, args, emit, undefined, assistant)
    : backend.agentRunner(args.agent).start(args, emit);
  const controls = createInterface({ input: process.stdin });
  controls.on("line", line => {
    void (async () => {
      const command = JSON.parse(line) as string;
      const row = store.command(id, command);
      if (!row || row.result !== "accepted") throw new Error("Execution command unavailable");
      const result = await applyExecutionCommand(handle, row.body);
      if (!stopping) send({ kind: "receipt", command, result });
    })().catch(() => { handle.cancel(); process.exit(1); });
  });
  controls.on("close", () => { if (!stopping) handle.cancel(); });
  process.once("SIGTERM", () => handle.cancel());
  launched("success");
  telemetry.producer.flush();
  void telemetry.producer.send();
  send({ kind: "ready" });
  await handle.done;
  lost = false;
} catch {
  emit({ taskId: record.taskId, kind: "error", payload: { message: "Execution provider stopped unexpectedly" } });
} finally {
  stopping = true;
  await backend.close();
  telemetry.producer.close();
  store.close();
  send({ kind: "exit", lost });
  process.exit(lost ? 1 : 0);
}
