import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PinkyRememberLanguageSchema, PinkyScheduleSchema } from "@palmagent/shared/requests";
import { controlRequest } from "../modules/tasks/adapters/inbound/session-control.js";

const [directory, taskId, runId] = process.argv.slice(2);
if (!directory || !taskId || !runId) throw new Error("A Pinky conversation and active turn are required.");
const tool = new McpServer({ name: "pinky", version: "1" });
tool.registerTool("schedule_reminder", {
  description: "Save a one-time reminder in the current Pinky chat. Returns the scheduled time and message after the conversation store commits.",
  inputSchema: PinkyScheduleSchema.shape,
}, async input => {
  const receipt = await controlRequest(directory, "/pinky/reminder", { taskId, runId, input });
  return { content: [{ type: "text", text: JSON.stringify(receipt) }] };
});
tool.registerTool("remember_reply_language", {
  description: "Remember the user's preferred reply language across Pinky chats, or forget it. Use only for a personal language preference expressed in the current user message.",
  inputSchema: PinkyRememberLanguageSchema.shape,
}, async input => {
  const receipt = await controlRequest(directory, "/pinky/reply-language", { taskId, runId, input });
  return { content: [{ type: "text", text: JSON.stringify(receipt) }] };
});
await tool.connect(new StdioServerTransport());
