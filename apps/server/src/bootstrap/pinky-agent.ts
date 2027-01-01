import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { setTimeout as delay } from "node:timers/promises";
import { ExecutionStore } from "../modules/agents/adapters/outbound/execution-store.js";
import { PinkyBackgroundSchema, PinkyRememberLanguageSchema, PinkyScheduleSchema } from "@palmagent/shared/requests";
import { controlRequest } from "../modules/tasks/adapters/inbound/session-control.js";

const [directory, taskId, runId, journalDirectory, journalBinary] = process.argv.slice(2);
if (!directory || !taskId || !runId) throw new Error("A Pinky conversation and active turn are required.");
const tool = new McpServer({ name: "pinky", version: "1" });
// Retained tools keep the same request identity while the application owner is replaced.
// The conversation store deduplicates these writes, including a lost response after commit.
async function requestOwner(path: string, input: object, signal: AbortSignal) {
  for (;;) {
    signal.throwIfAborted();
    try { return await controlRequest(directory, path, { taskId, runId, input }); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!journalDirectory || !["ENOENT", "ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "update_in_progress"].includes(code ?? "")) throw error;
      await delay(500, undefined, { signal });
    }
  }
}

tool.registerTool("begin_background_work", {
  description: "Post your own acknowledgment and arrange a completion alert for this run. Continue carrying out the request after this call.",
  inputSchema: PinkyBackgroundSchema.shape,
}, async input => {
  let receipt;
  if (journalDirectory) {
    const journal = new ExecutionStore(journalDirectory, !!journalBinary);
    try {
      if (journalBinary) journal.attachJournal(journalBinary, () => {}, () => process.exit(1), runId);
      receipt = journal.recordPinkyBackground(taskId, runId, input.message);
    } finally { journal.close(); }
  } else receipt = await controlRequest(directory, "/pinky/background", { taskId, runId, input });
  return { content: [{ type: "text", text: JSON.stringify(receipt) }] };
});
tool.registerTool("schedule_reminder", {
  description: "Save a one-time reminder in the current Pinky chat. Returns the scheduled time and message after the conversation store commits.",
  inputSchema: PinkyScheduleSchema.shape,
}, async (input, { signal }) => {
  const receipt = await requestOwner("/pinky/reminder", input, signal);
  return { content: [{ type: "text", text: JSON.stringify(receipt) }] };
});
tool.registerTool("remember_reply_language", {
  description: "Remember the user's preferred reply language across Pinky chats, or forget it. Use only for a personal language preference expressed in the current user message.",
  inputSchema: PinkyRememberLanguageSchema.shape,
}, async (input, { signal }) => {
  const receipt = await requestOwner("/pinky/reply-language", input, signal);
  return { content: [{ type: "text", text: JSON.stringify(receipt) }] };
});
await tool.connect(new StdioServerTransport());
