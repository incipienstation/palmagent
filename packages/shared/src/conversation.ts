import { readPinkyReply } from "./pinky-reply.js";
import { TURN_RESULT_MISSING } from "./events.js";
import type { AgentEvent, AgentEventKind, AgentKind, AssistantPhase, AssistantTextPayload } from "./events.js";
import type { TraceOperation } from "./conversation-trace.js";
export type LogItem =
  | { key: number; endSeq?: number; kind: "assistant_text"; ts?: number; agent: AgentKind; text: string; pinkyReport?: string; pinkyOptions?: AssistantTextPayload["pinkyOptions"]; replyTo?: AssistantTextPayload["replyTo"]; messageId?: string; phase?: AssistantTextPayload["phase"]; generatedImages?: { path: string; key: number }[] }
  | { key: number; endSeq?: number; kind: Exclude<AgentEventKind, "assistant_text">; event: AgentEvent; detailsDeferred?: boolean };

/** Codex records injected environment updates as user-role messages in native history. */
export function isNativeEnvironmentContext(event: AgentEvent): boolean {
  if (event.agent !== "codex" || event.kind !== "status") return false;
  const p = event.payload as { subtype?: unknown; source?: unknown; text?: unknown } | null;
  if (p?.subtype !== "followup" || p.source !== "local" || typeof p.text !== "string") return false;
  const text = p.text.trim(), end = "</environment_context>";
  return text.startsWith("<environment_context>") && text.endsWith(end)
    && text.indexOf(end) === text.length - end.length;
}

export function appendHistoryEvent(items: LogItem[], event: AgentEvent, seq: number, detailsDeferred = false): void {
  if (isNativeEnvironmentContext(event)) return;
  if (event.kind === "assistant_text") {
    const payload = event.payload ?? { text: "" };
    const text = typeof payload.text === "string" ? payload.text : "";
    const messageId = typeof payload.messageId === "string" ? payload.messageId : undefined;
    const phase = payload.phase === "progress" || payload.phase === "partial" || payload.phase === "final" ? payload.phase : undefined;
    const last = items.at(-1);
    if (last?.kind === "assistant_text" && last.agent === event.agent && last.messageId === messageId && (messageId !== undefined || last.phase === phase)) {
      items[items.length - 1] = { ...last, endSeq: seq, text: last.text + text };
    } else items.push({ key: seq, endSeq: seq, kind: "assistant_text", ts: event.ts, agent: event.agent, text, messageId, phase,
      ...(payload.pinkyReport && { pinkyReport: payload.pinkyReport }),
      ...(payload.pinkyOptions && { pinkyOptions: payload.pinkyOptions }), ...(payload.replyTo && { replyTo: payload.replyTo }) });
  } else items.push({ key: seq, endSeq: seq, kind: event.kind, event, ...(detailsDeferred ? { detailsDeferred: true } : {}) });
}

// Durable display projection version; native readers reject incompatible stored projections.
export const CONVERSATION_PROJECTION_VERSION = 7;
export const CONVERSATION_PAGE_ITEMS = 30;
export const CONVERSATION_PAGE_BYTES = 256 * 1024;
export const CONVERSATION_ITEM_BYTES = 48 * 1024;
export const CONVERSATION_DETAIL_ITEMS = 50;
export interface ConversationContentRef { key: number; version: string; member?: number; label: string }
export type ConversationItem = TranscriptRow & { endSeq: number; revision: number; content?: ConversationContentRef };
export type ConversationPatch = { key: number; revision: number; item: ConversationItem | null };
export interface ConversationDetails { items: ConversationItem[]; nextAfter: number | null; cursor: number }
export interface ConversationContent { chunk: string; nextOffset: number | null; version: string }
export type ConversationActivity = "idle" | "working" | "output" | "blocked" | "ended";


export function payload(item: LogItem): Record<string, unknown> {
  if (item.kind === "assistant_text") return {};
  const value = item.event.payload;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Unattributed legacy image events are work details; explicit message images remain visible. */
export function traceImage(item: LogItem): boolean {
  return item.kind === "output_image" && payload(item).source !== "message";
}

export function failed(item: LogItem): boolean {
  const p = payload(item);
  return item.kind === "error" || p.is_error === true || p.status === "failed" ||
    (typeof p.exit_code === "number" && p.exit_code !== 0) ||
    (item.kind === "status" && p.subtype === "process_exit" && typeof p.code === "number" && p.code !== 0) ||
    (item.kind === "result" && typeof p.subtype === "string" && p.subtype.startsWith("error"));
}

export function userMessage(item: LogItem): boolean {
  return item.kind === "status" && ["dispatch", "followup", "steer", "answer"].includes(String(payload(item).subtype));
}

export type Activity = { type: "activity"; key: number; items: LogItem[]; live: boolean; preview?: string; previewContent?: ConversationContentRef;
  disclosureKey?: number; operations?: TraceOperation[]; summary?: { label: string; count: number; running?: string; failed?: number }; details?: boolean };
export type RunFailure = { type: "failure"; key: number; items: LogItem[]; previous: boolean; completed?: boolean };
export type TranscriptRow = Activity | RunFailure | { type: "message"; key: number; item: LogItem; approvalDecision?: "approve" | "deny" };

export function runInterrupted(failure: RunFailure): boolean {
  return !failure.completed && failure.items.some((item) => item.kind === "result" ||
    (item.kind === "status" && payload(item).subtype === "process_exit") ||
    (item.kind === "error" && payload(item).code === TURN_RESULT_MISSING));
}

// This is a view over the retained stream, never a destructive filter. Explicit
// provider phase markers can arrive after text deltas. Placement follows the
// first explicit classification, including metadata arriving after text. Until
// a phase is known, retain the prose in the conversation rather than guessing.
export function presentTranscript(log: LogItem[], live: boolean): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  let turn: LogItem[] = [];
  let failure: RunFailure | undefined;
  let stopped = false;
  const flush = (active: boolean) => {
    if (!turn.length) return;
    const start = rows.length;
    const generatedImages = turn.flatMap(item => {
      if (item.kind !== "output_image" || item.event.kind !== "output_image" || !("path" in item.event.payload)) return [];
      return [{ path: item.event.payload.path, key: item.key }];
    });
    const withImages = (item: LogItem): LogItem => item.kind === "assistant_text" && generatedImages.length
      ? { ...item, generatedImages } : item;
    const phases = new Map<string, AssistantPhase | undefined>();
    for (const item of turn) {
      if (item.kind === "assistant_text" && item.messageId && !phases.has(item.messageId)) phases.set(item.messageId, item.phase);
      const p = payload(item);
      if (p.subtype === "assistant_message" && typeof p.messageId === "string" && phases.get(p.messageId) === undefined && (p.phase === "progress" || p.phase === "partial" || p.phase === "final")) {
        phases.set(p.messageId, p.phase);
      }
    }
    const phaseOf = (item: LogItem) => item.kind === "assistant_text"
      ? item.messageId ? phases.get(item.messageId) : item.phase : undefined;
    const latestProgress = turn.filter((item) => phaseOf(item) === "progress").at(-1);
    let group: Activity | undefined;
    const texts = new Set(turn.flatMap((item) => item.kind === "assistant_text" && phaseOf(item) !== "progress" ? [item.text.trim()] : []));
    for (const item of turn) {
      const p = payload(item);
      // User interruption is a control outcome. Keep its raw diagnostics in
      // execution records without presenting expected shutdown as a run failure.
      // Native/shared sessions report interruption directly, without a Stop marker.
      if (item.kind === "status" && p.subtype === "stop" || item.kind === "result" && p.subtype === "interrupted") stopped = true;
      if (stopped && (
        item.kind === "error" && p.code === TURN_RESULT_MISSING ||
        item.kind === "status" && p.subtype === "process_exit" ||
        item.kind === "result" && ["interrupted", "error_during_execution"].includes(String(p.subtype))
      )) continue;
      // Tool failures are work details. Run errors have one disclosure across
      // error/result/process-exit signals, including signals after result flush.
      if (failed(item) && item.kind !== "tool_call" && item.kind !== "tool_result") {
        if (!failure) {
          failure = { type: "failure", key: item.key, items: [], previous: false };
          rows.push(failure);
        }
        failure.items.push(item);
        failure.completed = false;
        continue;
      }
      if (item.kind === "result" && failure) failure.completed = true;
      // Late message classification belongs to the preceding disclosure. Do not
      // move its membership (and open state) when work resumes after an answer.
      if (item.kind === "status" && p.subtype === "assistant_message") {
        const previous = rows.slice(start).reverse().find((row): row is Activity => row.type === "activity");
        previous?.items.push(item);
        continue;
      }
      const machinery = item.kind === "status" || item.kind === "tool_call" || item.kind === "tool_result" || traceImage(item) || item.kind === "result";
      const background = machinery || phaseOf(item) === "progress";
      if (background) {
        if (!group) {
          group = { type: "activity", key: item.key, items: [], live: false };
          rows.push(group);
        }
        group.items.push(item);
        if (item === latestProgress && active && item.kind === "assistant_text") group.preview = item.text;
      }
      // Visible answers and explicit message images separate consecutive work groups. Never move
      // later tools above content the user has already started reading.
      if (!background) {
        group = undefined;
        rows.push({ type: "message", key: item.key, item: withImages(item) });
      }
      if (item.kind === "result" && !failed(item) && typeof p.result === "string" && p.result.trim() && !texts.has(p.result.trim())) {
        const replyTo = readPinkyReply(p.replyTo);
        const answer: LogItem = { key: item.key, kind: "assistant_text", ts: item.event.ts, agent: item.event.agent, text: p.result, phase: "final", ...(replyTo && { replyTo }) };
        rows.push({ type: "message", key: item.key, item: withImages(answer) });
        texts.add(p.result.trim());
      }
    }
    // Lifecycle/result-only bands do not deserve their own row. Retain them in
    // the nearest work disclosure, or in Verbose when a turn contains no work.
    const groups = rows.slice(start).filter((row): row is Activity => row.type === "activity");
    const work = groups.filter((group) => group.items.some((item) =>
      item.kind === "tool_call" || item.kind === "tool_result" || traceImage(item) || phaseOf(item) === "progress"));
    const keep = new Set(work);
    for (const group of groups) {
      if (keep.has(group)) continue;
      const target = work.find((candidate) => candidate.key > group.key) ?? work.at(-1);
      if (target) target.items = [...target.items, ...group.items].sort((a, b) => a.key - b.key);
    }
    // Keep the earliest member sequence as the React/Virtuoso key so streaming
    // classification never remounts the disclosure and flashes its content.
    for (const group of groups) {
      if (!keep.has(group)) continue;
      group.key = group.items.reduce((key, item) => Math.min(key, item.key), group.key);
    }
    const visible = rows.slice(start).filter((row) => row.type !== "activity" || keep.has(row));
    rows.splice(start, rows.length - start, ...visible);
    if (active) {
      const last = visible.filter((row): row is Activity => row.type === "activity").at(-1);
      if (last) last.live = true;
    }
    turn = [];
  };
  for (const item of log) {
    const p = payload(item);
    if (item.kind === "status" && p.subtype === "context_compacted") { flush(false); continue; }
    // Answers and steering continue the same run; only a new request or a
    // provider turn start makes the previous run's error historical.
    if (item.kind === "status" && ["dispatch", "followup", "turn_started"].includes(String(p.subtype))) {
      flush(false);
      if (failure) failure.previous = true;
      failure = undefined;
      stopped = false;
    }
    if (userMessage(item) || item.kind === "question" || item.kind === "approval_request") {
      flush(false);
      rows.push({ type: "message", key: item.key, item });
    } else {
      if (item.kind === "status" && p.subtype === "turn_started") flush(false);
      turn.push(item);
      if (item.kind === "result") flush(false);
    }
  }
  flush(live);
  return rows;
}

export function activityLabel(group: Activity): string {
  // Older persisted summaries include a failure tally. Keep failures on individual steps.
  if (group.summary) return group.summary.label.replace(/ · \d+ failed$/, "");
  if (group.operations) {
    const tools = group.operations.filter(step => step.kind === "tool").length;
    const count = tools ? `${tools} ${tools === 1 ? "tool" : "tools"}` : `${group.operations.length} ${group.operations.length === 1 ? "step" : "steps"}`;
    return `Activity · ${count}`;
  }
  const tools = new Set<string | number>();
  for (const item of group.items) {
    const p = payload(item);
    if (item.kind === "tool_call") tools.add(typeof p.id === "string" ? p.id : item.key);
  }
  const count = tools.size ? `${tools.size} ${tools.size === 1 ? "tool" : "tools"}` : `${group.items.length} ${group.items.length === 1 ? "event" : "events"}`;
  return `Activity · ${count}`;
}
