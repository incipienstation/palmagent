import type { ConversationItem, ConversationPatch, ConversationActivity } from "./conversation.js";
// Wire protocol between the dispatcher backend and clients (the PWA, demo, and
// operator tooling). The browser reads with SSE and controls tasks with REST.
import type { AgentEvent, AgentKind } from "./events.js";
import type { Repo, Routine, RoutineRun, TaskState } from "./task.js";

// ---- REST request bodies ----
export type { CreateRepoRequest } from "./requests.js";
// An image the user attached to a prompt (pasted or picked in the PWA).
// Claude gets it as a base64 image content block; Codex as a temp file via -i.
export type { ImageAttachment } from "./requests.js";
export type { CreateTaskRequest } from "./requests.js";
export type { FollowupRequest } from "./requests.js";
export type { SteerRequest } from "./requests.js";
export type { ApproveRequest } from "./requests.js";
// The user's answer to a Claude AskUserQuestion (the task is `awaiting_input`).
// One entry per question asked; `selected` holds the chosen option label(s)
// (empty = that question was skipped), `notes` an optional free-text custom
// answer. `requestId` must match the pending question's id.
export type { QuestionAnswer } from "./requests.js";
export type { AnswerRequest } from "./requests.js";

// ---- REST response bodies ----
export interface ReposResponse {
  repos: Repo[];
}
export interface TasksResponse {
  tasks: TaskState[];
}
export interface TaskResponse {
  task: TaskState;
}
export interface SteerResponse {
  injected: boolean; // true = interrupted mid-turn (Claude); false = queued as next turn (Codex)
  queued: boolean;
  restarted?: boolean; // the active turn was interrupted to resume with a new model/effort
}
export interface ErrorResponse {
  error: string;
}

// ---- Usage stats (per-agent aggregate over the result event log) ----
// Account quotas are separate from these local result-event totals. The reported
// fields distinguish a real zero from a metric the CLI never supplied.
export type AgentUsageMetric = "totalCostUsd" | "durationMs" | "inputTokens" | "cachedInputTokens" | "outputTokens" | "reasoningOutputTokens";
export interface AgentUsage {
  agent: AgentKind;
  taskCount: number; // tasks ever dispatched to this agent (any final status)
  turnCount: number; // completed turns (one result event each)
  totalCostUsd: number; // Σ total_cost_usd (Claude)
  durationMs: number; // Σ duration_ms (Claude) — wall-clock spent in turns
  inputTokens: number; // Σ usage.input_tokens (Codex)
  cachedInputTokens: number; // Σ usage.cached_input_tokens (Codex; subset of input)
  outputTokens: number; // Σ usage.output_tokens (Codex)
  reasoningOutputTokens: number; // Σ usage.reasoning_output_tokens (Codex; subset of output)
  reported?: AgentUsageMetric[];
}
export interface UsageResponse {
  usage: AgentUsage[]; // one row per agent kind that has at least one task
}

// ---- Repo discovery & path picking (mobile-first "Add a repo" picker) ----
// Tap-first registration: GET /api/repos/discover lists git repos found under
// the configured scan roots (REPO_ROOTS), GET /api/fs/list backs the drill-down
// folder browser, and GET /api/repos/validate pre-checks a manually typed path
// before registration (✓ state, root snapping, "did you mean" suggestions).
export interface DiscoveredRepo {
  path: string; // absolute work-tree root
  name: string; // basename(path)
  branch: string; // current HEAD branch ("HEAD" when detached/unknown)
  lastActivityAt: number; // mtime of .git/HEAD — proxy for "recently worked on"
  repoId?: string; // present when this path is already registered
}
export interface DiscoverReposResponse {
  repos: DiscoveredRepo[]; // sorted by lastActivityAt desc
  roots: string[];
  scannedAt: number;
}
export interface ValidateRepoPathResponse {
  input: string;
  resolved: string; // after ~ expansion + path resolution
  exists: boolean;
  isDir: boolean; // an existing directory — registrable even without git (as a plain folder)
  isGit: boolean;
  root?: string; // git toplevel — differs from `resolved` for paths inside a repo
  branch?: string;
  repoId?: string; // already registered under this id
  suggestions: string[]; // closest discovered repo roots when the path is invalid
}
export interface FsEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
}
export interface FsListResponse {
  path: string; // the listed directory (resolved)
  parent?: string; // absent at the filesystem root
  root?: string; // git toplevel containing `path`, when inside a repo
  entries: FsEntry[]; // child directories only (dotdirs + node_modules hidden)
}

// ---- Routines ----
export type { CreateRoutineRequest } from "./requests.js";
export type { UpdateRoutineRequest } from "./requests.js";
export interface RoutinesResponse {
  routines: Routine[];
}
export interface RoutineResponse {
  routine: Routine;
}
export interface RoutineRunsResponse {
  runs: RoutineRun[]; // most-recent first
}

// ---- Web Push ----
// The browser's PushSubscription.toJSON() shape; kept loose on purpose so the
// client can pass it through without re-validation.
export type { PushSubscriptionJson } from "./requests.js";
export interface PushKeyResponse {
  publicKey: string; // VAPID public key (base64url) for pushManager.subscribe
}
export type { PushSubscribeRequest } from "./requests.js";
export type { PushUnsubscribeRequest } from "./requests.js";
// The payload a push message carries (sw.ts shows it as a notification).
export interface PushPayload {
  tag?: string; // Independent notifications in the same conversation.
  title: string;
  body: string;
  taskId?: string;
  url?: string; // SPA route to open on notification click, e.g. "/#/task/t123"
}

// ---- SSE frames (the `data:` payload carried over text/event-stream) ----
// `event` frames carry an `id:` line with the global event id or scoped task
// sequence. The server sends only events produced after each connection opens;
// persisted history and reconnect gaps are read from REST.
export interface SseEventFrame {
  type: "event";
  event: AgentEvent;
  detailsDeferred?: boolean;
}
export interface SseTaskChangesFrame {
  type: "task-changes";
  tasks: TaskState[];
  removed: string[];
}

export interface SseTasksFrame {
  type: "tasks";
  tasks: TaskState[];
  // Durable per-task boundary captured when this connection subscribed (0 if empty).
  // Clients load any missing events through this sequence using the REST history API.
  historyThrough?: number;
  version?: string;
}
// Sent after the corresponding durable read has changed. The inbox stream
// carries these even when conversation event bodies are disabled.
export interface SseReadChangeFrame {
  taskLimits?: string;
  terminals?: true;
  repos?: true;
  type: "read-change";
  usage?: true;
  routines?: true;
  routineId?: string;
}
// History pages use the same per-task sequence as the scoped SSE cursor.
export interface TaskHistoryEvent {
  seq: number;
  event: AgentEvent;
  // Compact transcript pages retain summary fields and defer bulky tool input/output.
  detailsDeferred?: boolean;
}
export interface TaskHistoryResponse {
  transcript?: ConversationItem[];
  activity?: ConversationActivity;
  events: TaskHistoryEvent[];
  // Exclusive key for the preceding display-record or legacy event page.
  before: number | null;
  // Durable per-task high-water mark captured with the REST page.
  cursor: number;
}
export interface TaskHistoryChangesResponse {
  transcript?: ConversationPatch[];
  activity?: ConversationActivity;
  // A revision can replace several rows; this tie-breaker resumes within it.
  nextKey?: number;
  events: TaskHistoryEvent[];
  after: number;
  through: number;
  // Cursor to use for the next bounded page, or null when caught up through `through`.
  nextAfter: number | null;
}
export interface TaskActivityDetailsResponse {
  events: TaskHistoryEvent[];
  from: number;
  through: number;
  cursor: number;
}
export const HISTORY_PAGE_EVENTS = 200;
export type SseFrame = { type: "history-change"; taskId: string; through: number } | SseEventFrame | SseTasksFrame | SseTaskChangesFrame | SseReadChangeFrame | { type: "updates" };

// ---- auth (in-app WebAuthn / passkeys) ----
// GET /api/auth/me. The WebAuthn options/response payloads (login/register) are
// the library's own JSON shapes and are passed through opaquely, so they are not
// redefined here.
export interface AuthMe {
  authenticated: boolean;
  // False when the server doesn't enforce auth (dev/demo) — the client then skips
  // the login gate entirely.
  required: boolean;
  credentialCount: number;
  githubEnabled?: boolean;
}
export interface EnrollTokenResponse {
  token: string;
  expiresAt: number;
}
