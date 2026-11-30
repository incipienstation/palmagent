import { createInterface } from "node:readline";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const sessionId = "937ebda2-5489-4f8e-b36b-f89a71fda3c1";
const record = value => appendFileSync(join(process.env.PROBE_CONTROL, "acp.jsonl"), JSON.stringify(value) + "\n");
const send = value => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...value }) + "\n");
const sdk = message => send({ method: "_claude/sdkMessage", params: { sessionId, message } });
const background = tasks => sdk({ type: "system", subtype: "background_tasks_changed", tasks });
const chunk = text => send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk",
  content: { type: "text", text } } } });
let prompt;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line);
  switch (method) {
    case "initialize":
      send({ id, result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } } });
      break;
    case "session/new":
    case "session/resume":
      record({ method, sessionId: params.sessionId });
      send({ id, result: { sessionId } });
      break;
    case "session/set_mode":
      record({ mode: params.modeId });
      send({ id, result: {} });
      break;
    case "session/prompt":
      record({ method, pid: process.pid });
      prompt = id;
      if (process.argv.includes("--dangerously-skip-permissions")) {
        chunk("Tool automatically approved");
        send({ id, result: { stopReason: "end_turn" } });
        break;
      }
      send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "usage_update", used: 3000, size: 12000 } } });
      send({ id: "permission", method: "session/request_permission", params: { sessionId,
        toolCall: { toolCallId: "tool", title: "Edit", rawInput: { file: "example.txt" } },
        options: [{ optionId: "always", name: "Always allow", kind: "allow_always" },
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" }] } });
      break;
    case "session/cancel":
      record({ method });
      send({ id: prompt, result: { stopReason: "cancelled" } });
      break;
    case undefined:
      if (id === "permission") {
        record({ decision: result?.outcome?.optionId, pid: process.pid });
        if (process.argv.includes("acp")) {
          chunk("Permission received");
          send({ id: prompt, result: { stopReason: "end_turn" } });
          break;
        }
        send({ id: "choice", method: "elicitation/create", params: { mode: "form", sessionId, message: "Continue?",
          requestedSchema: { type: "object", properties: { question_0: { type: "string", oneOf: [{ const: "Yes", title: "Yes" }] },
            question_0_custom: { type: "string" } } } } });
      }
      if (id === "choice") {
        record({ answer: result?.content });
        background([{ task_id: "shell", run_id: "shell-run", task_type: "local_bash" }]);
        chunk("started background command");
        sdk({ type: "result", subtype: "success", num_turns: 1, result: "started background command", total_cost_usd: 0.01 });
        send({ id: prompt, result: { stopReason: "end_turn" } });
        const timer = setInterval(() => {
          if (!existsSync(join(process.env.PROBE_CONTROL, "shell.release"))) return;
          clearInterval(timer);
          // The live set can empty before the terminal notification or its reply.
          background([]);
          sdk({ type: "system", subtype: "task_notification", task_id: "shell", run_id: "shell-run",
            status: "completed", summary: "Command finished" });
          sdk({ type: "system", subtype: "session_state_changed", state: "running" });
          chunk("background result");
          sdk({ type: "result", subtype: "success", num_turns: 1, result: "background result", total_cost_usd: 0.03,
            origin: { kind: "task-notification", runId: "shell-run" } });
        }, 20);
      }
      break;
  }
}
