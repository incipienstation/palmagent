import type { MessageAction, MessageQueue, TaskState } from "@palmagent/shared";
import type { StoredMessage } from "../../../domain/models.js";

export type QueueOperation =
  | { kind: "receipt"; id: string; fingerprint: string }
  | { kind: "submit"; message: StoredMessage; expectedRunId?: string | null; canStart: boolean; hasSettings: boolean }
  | { kind: "act"; id: string; action: MessageAction & { attachments?: StoredMessage["attachments"] }; now: number; canStart: boolean }
  | { kind: "claimSend"; id: string; canStart: boolean }
  | { kind: "claimNext"; now: number; canStart: boolean }
  | { kind: "beginRun"; id: string; initialMessage?: string; compaction?: string; retained: boolean }
  | { kind: "rejectBeforeStart"; error: string }
  | { kind: "rejectStart"; id: string; error: string }
  | { kind: "delivered"; id: string }
  | { kind: "sharedDeliveryFailed"; id: string; unknown: boolean }
  | { kind: "settleSteer"; id: string; delivery: "unknown" | "delivered" | "rejected" | "receiptLost" }
  | { kind: "finish"; failed: boolean; error?: string }
  | { kind: "recover"; live: boolean }
  | { kind: "sharedRuntimeStarted" | "stopWaiting" | "pause" | "resume" };

export interface QueueReceipt {
  changed: boolean;
  claimed?: StoredMessage;
  receipt?: MessageQueue;
  runId: string | null;
}

export type TurnTicket = import("./event-batches.js").TurnTicket;
export type TurnObservation = { kind: "error"; message?: string } | { kind: "result"; failed: boolean }
  | { kind: "processExit"; success: boolean } | { kind: "reattachFailed" | "output" };
export type TurnDisposition = "ignore" | "replay" | "publish" | "stopForSessionMismatch";

export interface RecoveryResult {
  reattached: string[];
  recovered: string[];
  interruptedRuns?: Record<string, string>;
}

/** The coordinator holds admission and callbacks until recovery commits. */
export type TaskMetadata = Pick<import("./persistence.js").TaskRepository,
  "setTaskPin" | "setTaskPinOrder" | "setProviderTitle" | "setTaskTitle" | "setTaskStatus" | "setTaskSession" |
  "setSessionControl" | "setTaskSettings" | "setTaskPrs" | "setTaskPendingInput" | "setTaskPendingApproval" | "insertApproval"> & {
    transaction(work: () => void): void;
  };

export interface SharedObservation {
  running: boolean; sending: boolean; completed?: boolean; model?: string; effort?: string;
  question?: string; approval?: string; runId: string; now: number;
}

export type TaskAction = "write" | "answer" | "approve" | "steer" | "stop" | "cancel" | "archive" | "handoff" | "followup";
export interface ActionRequest { action: TaskAction; account?: string; permission?: boolean; expected?: { id: string | null }; handle: boolean; connected: boolean; now: number }
export type ActionEffect = "owned" | "inject" | "shared" | "resumeCommand" | "checkpoint" | "followup" | "noop" | "pause" | "interrupt" | "dequeue" | "cancel" | "archive";
type Account = import("@palmagent/shared").TaskAccount;
export interface CreationFacts {
  accounts: Account[]; defaultAccount?: string; agent: TaskState["agent"]; selected?: string; isolate?: boolean; vcs: string;
}
export type InputReceipt = { action: "answer"; requestId: string; now: number }
  | { action: "approve"; requestId?: string; decision: string; body: string | null; now: number };
export type TaskEdit = { action: "pin"; pinned: boolean } | { action: "rename"; title: string } |
  { action: "order"; targetId: string; placement: "before" | "after" } |
  { action: "pulls"; patches: Record<string, Partial<NonNullable<TaskState["prs"]>[number]>> };

export interface RetainedTurns {
  editTask(taskId: string, edit: TaskEdit): {
    updatedAt?: number; pinnedAt?: number | null; title?: string; prs?: TaskState["prs"];
    order?: string[]; changes?: { taskId: string; pinnedAt: number; updatedAt: number }[];
  };
  replyCaptures(): { taskId: string; revision: number; sessionId: string | null }[];
  captured(taskId: string, revision: number): void;
  planCreation(facts: CreationFacts): { account: Account; isolate: boolean } | null;
  settleInput(taskId: string, receipt: InputReceipt): TaskState["status"] | null;
  finishTurn(taskId: string, failed: boolean, now: number, error?: string): TaskState["status"];
  creation(id: string, repo: string, agent: string, prompt: string): boolean | null;
  taskAction(id: string, request: ActionRequest): ActionEffect;
  sharedSnapshot(taskId: string, observation: SharedObservation): Pick<TaskState, "status" | "interrupted"> & { wasActive: boolean } | null;
  readonly metadata: TaskMetadata;
  readonly attachments: import("./attachments.js").AttachmentIndex;
  transaction<T>(work: () => T): T;
  create<T>(task: TaskState, prepareFiles?: () => T): T | undefined;
  dispatch<T>(task: TaskState, prompt: (attachments?: T) => unknown, save?: () => T | undefined): import("../../../domain/models.js").EventRow;
  recover(live: string[], reattach: (taskId: string) => void, now: number, legacy?: boolean): RecoveryResult;
  track(taskId: string, runId: string | null, baseline: number): TurnTicket;
  observe(ticket: TurnTicket, event: TurnObservation, expectedSession?: string, observedSession?: string, rawSeq?: number): TurnDisposition;
  end(ticket: TurnTicket, compacting?: boolean, steerRestart?: boolean): import("../../../domain/turn-policy.js").TurnEvidence | null;
  readyAt(taskId: string, now: number): number | null;
  queue(taskId: string, operation: QueueOperation, preview?: boolean): QueueReceipt;
  start(taskId: string, runId: string, now: number): void;
}
