import { codexQuestion, messagePhase } from "../../../../platform/process/codex-message.js";
import { codexGeneratedImage } from "../../../../platform/process/codex-generated-image.js";
import { expandHome } from "../../../../platform/filesystem/paths.js";
import { processIdentity } from "../../../../platform/process/identity.js";
export { processIdentity } from "../../../../platform/process/identity.js";
import { claudeMessageTokens } from "../../../../platform/process/claude-context.js";
import { contextUsageStatus } from "@palmagent/shared";
import type { AgentEventKind, AgentEventPayloads } from "@palmagent/shared";
import { createHash } from "node:crypto";
import { readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import type { AgentEvent, AgentKind, SessionControl, TaskState } from "@palmagent/shared";
import { extractOutputImages } from "../../application/attachments/output-images.js";
import { claudeProjectDirectory } from "./claude-project-directory.js";
import { scanTranscript } from "./native-transcript.js";

export const nativeHome = (agent: AgentKind) => resolve(agent === "antigravity" ? join(homedir(), ".gemini", "antigravity-cli") : agent === "claude"
  ? (process.env.CLAUDE_CONFIG_DIR ? expandHome(process.env.CLAUDE_CONFIG_DIR) : join(homedir(), ".claude"))
  : process.env.CODEX_HOME ?? join(homedir(), ".codex"));
export const shellQuote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";

export function resumeCommand(task: TaskState, socketDirectory?: string): string {
  if (!task.sessionId || !task.worktreePath || !task.sessionControl) throw new Error("Session is not available for handoff");
  const env = task.agent === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
  const args = task.agent === "claude" ? ["claude", "--resume", task.sessionId] : ["codex", "resume", task.sessionId, "--cd", task.worktreePath];
  if (task.sessionControl.owner === "shared") args.splice(1, 0, "--remote", `unix://${task.sessionControl.sharedSocket ?? ""}`);
  if (task.model && task.sessionControl.owner !== "shared") args.push("--model", task.model);
  if (task.agent === "claude") {
    if (task.effort) args.push("--effort", task.effort);
  } else if (task.effort && task.sessionControl.owner !== "shared") args.push("-c", `model_reasoning_effort=${task.effort}`);
  const instance = socketDirectory ? `PALMAGENT_SESSION_SOCKET_DIR=${shellQuote(socketDirectory)} ` : "";
  return `cd ${shellQuote(task.worktreePath)} && ${instance}${env}=${shellQuote(task.sessionControl.home)} ${args.map(shellQuote).join(" ")}`;
}

export function locateSession(agent: AgentKind, sessionId: string, cwd: string, home: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{7,127}$/.test(sessionId)) throw new Error("Invalid native session id");
  const root = realpathSync(home);
  const candidates: string[] = [];
  if (agent === "claude") candidates.push(join(claudeProjectDirectory(root, cwd), `${sessionId}.jsonl`));
  else {
    let visited = 0;
    const walk = (path: string, depth: number) => {
      if (depth > 4) return;
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (++visited > 100_000) throw new Error("Session index is too large; narrow the provider home");
        if (entry.isDirectory()) walk(join(path, entry.name), depth + 1);
        else if (entry.isFile() && entry.name.endsWith(`-${sessionId}.jsonl`)) candidates.push(join(path, entry.name));
      }
    };
    walk(join(root, "sessions"), 0);
  }
  if (candidates.length !== 1) throw new Error("Native transcript was not found uniquely in this provider home");
  const path = realpathSync(candidates[0]);
  if (relative(root, path).startsWith("..")) throw new Error("Native transcript escapes its provider home");
  return path;
}

export function checkpointSession(task: TaskState, afterMessageId?: string): SessionControl {
  const home = task.sessionControl?.home ?? nativeHome(task.agent);
  const transcript = locateSession(task.agent, task.sessionId!, task.worktreePath!, home);
  // A direct resume has no shell handoff cursor. Stop at the end of the
  // matched turn, leaving all later records for the normal preview importer.
  let turnId: string | undefined, afterTurnId: string | undefined;
  const previous = task.sessionControl?.transcript === transcript && task.sessionControl.importedRanges?.length
    ? task.sessionControl : undefined;
  const checkpoint = scanTranscript(transcript, task, previous, false, row => {
    if (!afterMessageId || row.type !== "event_msg") return;
    const event = row.payload;
    if (event?.type === "item_completed" && event.item?.type === "AgentMessage" && event.item.id === afterMessageId) {
      turnId = event.turn_id;
    }
    if (turnId && event?.type === "task_complete" && event.turn_id === turnId) {
      afterTurnId = turnId;
      return "stop";
    }
  });
  if (afterMessageId && !afterTurnId) throw new Error("Cannot match the last Palmagent reply to a completed Codex turn. History was not synchronized.");
  return { owner: "local", home, transcript, ...checkpoint,
    importedRanges: previous?.importedRanges ?? [], recentOffsets: previous?.recentOffsets ?? [],
    ...(afterTurnId ? { afterTurnId, sharedHistory: "provider" as const } : {}),
    authoredPrompt: task.sessionControl?.authoredPrompt,
    accountId: task.sessionControl?.accountId, accountName: task.sessionControl?.accountName };
}

export function synchronizeSession(task: TaskState, { preview = false } = {}): { control: SessionControl; events: AgentEvent[]; ids: string[]; overlap: number } {
  const control = task.sessionControl!;
  const expected = locateSession(task.agent, task.sessionId!, task.worktreePath!, control.home);
  if (expected !== control.transcript) throw new Error("Native transcript location changed");
  const events: AgentEvent[] = [];
  const ids: string[] = [];
  const questions = new Set<string>();
  const ranges = (control.importedRanges ?? []).map(range => ({ ...range }));
  const offsets = [...(control.recentOffsets ?? [])];
  // Never import a Palmagent-authored interval between two shell visits.
  const start = control.recheck === "full" ? ranges[0]?.start : control.recheck ? offsets[0] : undefined;
  let overlap = 0, range = 0;
  const checkpoint = scanTranscript(expected, task, control, preview, (row, offset) => {
    while (range < ranges.length && offset >= ranges[range].end) range++;
    const replay = offset < control.cursor;
    if (replay && (!ranges[range] || offset < ranges[range].start)) return;
    const direct = replay ? ranges[range].direct : !!control.afterTurnId;
    let index = 0;
    const ts = Number.isFinite(Date.parse(row.timestamp)) ? Date.parse(row.timestamp) : Date.now();
    const emit = <K extends AgentEventKind>(kind: K, payload: AgentEventPayloads[K]) => {
      if (kind === "question") {
        const { requestId } = payload as AgentEventPayloads["question"];
        if (questions.has(requestId)) return;
        questions.add(requestId);
      }
      if (!index && !replay) {
        offsets.push(offset);
        if (offsets.length > 64) offsets.shift();
      }
      if (replay) overlap++;
      const key = kind === "question" ? (payload as AgentEventPayloads["question"]).requestId : offset + "/" + index;
      ids.push("transcript/" + task.sessionId + "/" + key);
      index++;
      events.push({ taskId: task.taskId, agent: task.agent, sessionId: task.sessionId, kind, payload, ts } as AgentEvent);
    };
    if (task.agent === "codex" && row.type === "event_msg" && row.payload?.type === "token_count" && row.payload.info) {
      const info = row.payload.info;
      emit("status", { subtype: "usage", usage: { last: { totalTokens: info.last_token_usage?.total_tokens }, modelContextWindow: info.model_context_window } });
    }
    let message = task.agent !== "codex" && (row.type === "user" || row.type === "assistant") ? row.message : undefined;
    if (task.agent === "codex" && row.type === "event_msg") {
      // Legacy rollouts emit image_generation_end. Paginated rollouts keep the completed turn item.
      const item = row.payload?.type === "item_completed" ? row.payload.item : undefined;
      // Async questions have a completed message but no assistant response_item.
      // Keep the ordinary response_item path authoritative for all other replies.
      if (item?.type === "AgentMessage" && item.delivery === "async") {
        const question = codexQuestion(item);
        if (question) { emit("question", question); return; }
        message = { role: "assistant", id: item.id, phase: item.phase, content: item.content };
      }
      // Direct resumes have completed turn items. Raw user response records
      // also include injected context that was never typed in the terminal.
      if (direct && item?.type === "UserMessage") {
        const text = item.content?.filter((part: { type: string }) => part.type === "text")
          .map((part: { text: string }) => part.text).join("\n");
        if (text) emit("status", { subtype: "followup", text, source: "local" });
      }
      const generated = row.payload?.type === "image_generation_end" ? row.payload
        : item?.type === "ImageGeneration" || (item?.type === "Extension" && item.kind === "image_gen.generation") ? item : undefined;
      if (generated) {
        const image = codexGeneratedImage({ ...generated, savedPath: generated.savedPath ?? generated.saved_path });
        if (image) emit("output_image", image);
      }
    }
    if (task.agent === "codex" && row.type === "compacted") emit("status", { subtype: "context_compaction_started" });
    if (task.agent === "claude" && !row.isSidechain && !row.parent_tool_use_id) {
      if (row.type === "system" && row.subtype === "compact_boundary") emit("status", { subtype: "compact_boundary" });
      if (row.type === "assistant") {
        if (row.context_usage) {
          emit("status", contextUsageStatus(row.context_usage.total_tokens, row.context_usage.raw_max_tokens));
        } else if (row.message?.model && row.message.model !== "<synthetic>") {
          const used = claudeMessageTokens(row.message.usage);
          if (used !== undefined) emit("status", contextUsageStatus(used, null));
        }
      }
    }
    if (task.agent === "codex" && row.type === "response_item") {
      const item = row.payload;
      if (item?.type === "message") message = item;
      if (["function_call", "custom_tool_call"].includes(item?.type)) {
        if (item.name === "request_user_input_async") {
          let args = item.arguments ?? item.input;
          if (typeof args === "string") {
            try { args = JSON.parse(args); } catch { /* Preserve malformed calls as tool activity. */ }
          }
          const question = codexQuestion({ id: item.call_id, delivery: "async", questions: args?.questions });
          if (question) { emit("question", question); return; }
        }
        emit("tool_call", { name: item.name, input: item.arguments ?? item.input, id: item.call_id });
        return;
      }
      if (["function_call_output", "custom_tool_call_output"].includes(item?.type)) {
        const output = extractOutputImages(item.output);
        emit("tool_result", { content: output.payload, tool_use_id: item.call_id });
        for (const img of output.images) emit("output_image", { ...img, tool_use_id: item.call_id });
        return;
      }
    }
    if (!message || !["user", "assistant"].includes(message.role)) return;
    const content = Array.isArray(message.content) ? message.content : [{ type: "text", text: message.content }];
    const text = content.filter((b: Record<string, any>) => ["text", "input_text", "output_text", "Text"].includes(b.type) && typeof b.text === "string").map((b: Record<string, any>) => b.text).join("\n");
    if (text && message.role === "user" && !direct) emit("status", { subtype: "followup", text, source: "local" });
    if (text && message.role === "assistant") {
      const phase = task.agent === "codex"
        ? messagePhase(message.phase)
        : message.stop_reason === "tool_use" ? "progress" : message.stop_reason === "end_turn" ? "final" : undefined;
      emit("assistant_text", { text, ...(typeof message.id === "string" ? { messageId: message.id } : {}), ...(phase ? { phase } : {}) });
    }
    let imageCount = 0;
    for (const source of content) {
      const output = extractOutputImages(source);
      const block = output.payload as Record<string, any>;
      if (block.type === "tool_use") emit("tool_call", { name: block.name, input: block.input, id: block.id });
      if (block.type === "tool_result") emit("tool_result", { content: block.content, tool_use_id: block.tool_use_id, is_error: block.is_error });
      for (const img of output.images.slice(0, 4 - imageCount)) {
        imageCount++;
        emit("output_image", { ...img,
          ...(block.type === "tool_result" ? { tool_use_id: block.tool_use_id } : block.type === "tool_use" ? { tool_use_id: block.id }
            : { source: "message" as const }) });
      }
    }
  }, start);
  if (checkpoint.cursor > control.cursor) {
    const last = ranges.at(-1);
    if (last?.end === control.cursor && last.direct === !!control.afterTurnId) last.end = checkpoint.cursor;
    else ranges.push({ start: control.cursor, end: checkpoint.cursor, direct: !!control.afterTurnId });
  }
  const next: SessionControl = { ...control, ...checkpoint, importedRanges: ranges, recentOffsets: offsets,
    recheck: undefined, error: undefined };
  // Once a preview advances, keep its cursor even if the shared server comes online.
  if (next.afterTurnId && next.cursor > control.cursor) next.sharedHistory = "transcript";
  if (!preview) { next.owner = "palmagent"; delete next.waitPid; delete next.waitIdentity; }
  return { control: next, events, ids, overlap };
}
export const emptyTranscriptHash = createHash("sha256").digest("hex");
