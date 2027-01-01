import type { ImageAttachment } from "./requests.js";

// Normalized event schema shared by both agents and reused by the web client.
// The page only ever sees AgentEvent — it never knows whether it's talking to
// Claude or Codex.

/** Stable normalized error meaning, independent of provider-facing message text. */
export const TURN_RESULT_MISSING = "turn_result_missing";
export const AGENT_HOOK_STOPPED = "agent_hook_stopped";

export const AGENT_KINDS = ["claude", "codex", "antigravity"] as const;
export type AgentKind = typeof AGENT_KINDS[number];
export const AGENT_NAMES: Record<AgentKind, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" };

// Optional presentation metadata. Missing phase means unclassified prose and
// must never be treated as disposable progress, including persisted old events.
// Partial answers are user-facing content; only the turn result ends execution.
export type AssistantPhase = "progress" | "partial" | "final";
export interface AssistantTextPayload {
  pinkyReport?: string;
  pinkyOptions?: { answerId: string; labels: string[] };
  replyTo?: import("./pinky-reply.js").PinkyReplyTarget;
  text: string;
  messageId?: string;
  phase?: AssistantPhase;
}
export interface AssistantMessageStatus {
  subtype: "assistant_message";
  messageId: string;
  phase: AssistantPhase;
}

export type AgentEventKind =
  | "status" // lifecycle: init, turn started/ended, reasoning, retries
  | "output_image" // bounded raster image; payload: ImageAttachment
  | "assistant_text" // streamed assistant prose (token deltas for Claude, items for Codex)
  | "tool_call" // a tool/command the agent decided to run
  | "tool_result" // the result of a tool/command
  | "approval_request" // agent is asking for a user decision on a permission-gated action
  | "question" // agent is asking the user a multiple-choice question (Claude AskUserQuestion); payload: QuestionRequest
  | "result" // the turn finished — carries final text / usage
  | "error";

// ---- AskUserQuestion (Claude) ----
// When a Claude turn calls the AskUserQuestion tool, the headless CLI surfaces it
// over the stream-json permission channel (--permission-prompt-tool stdio). The
// adapter normalizes it into a "question" event so the page can render a tap-to-
// answer UI agent-agnostically. Codex questions are normalized to the same shape.
export interface AskQuestionOption {
  label: string; // the choice the user taps; sent back to the CLI verbatim
  description?: string; // optional one-line explanation shown under the label
}
export interface AskQuestion {
  id?: string; // provider question identity; text alone may not be unique
  question: string; // the question text (also the answer key the CLI expects)
  header?: string; // short category label (e.g. "Indentation")
  multiSelect?: boolean; // true => the user may pick more than one option
  options: AskQuestionOption[];
}
// The payload of a "question" event AND what the task carries while paused.
export interface QuestionRequest {
  requestId: string; // the CLI's control_request id — echoed back when answering
  questions: AskQuestion[];
}

// A provider permission prompt that Palmagent can present and answer. The input
// is opaque because each CLI owns its tool schema; it is echoed back only when
// the user explicitly approves the request.
export interface PermissionRequest {
  requestId: string;
  tool: string;
  input?: unknown;
  reason?: string;
}

/** Product-owned payloads are typed; provider tool and lifecycle data stay opaque. */
export interface AgentEventPayloads {
  assistant_text: AssistantTextPayload;
  question: QuestionRequest;
  approval_request: PermissionRequest;
  output_image: (ImageAttachment & { tool_use_id?: string; source?: "message" }) | { source: "message"; path: string } | { source: "message"; attachmentId: string };
  status: unknown;
  tool_call: unknown;
  tool_result: unknown;
  result: unknown;
  error: unknown;
}

export type AgentEvent<K extends AgentEventKind = AgentEventKind> = {
  [Kind in K]: {
    taskId: string;
    agent: AgentKind;
    kind: Kind;
    sessionId?: string;
    payload: AgentEventPayloads[Kind];
    ts: number;
  }
}[K];
