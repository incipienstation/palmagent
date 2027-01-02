import type { AgentEvent, AgentUsage, PermissionRequest, PinkyLanguage, PinkyReminder, PinkyReplyTarget, PrRef, QuestionRequest, TaskActivityDetailsResponse, TaskHistoryChangesResponse, TaskHistoryResponse, TaskState, TaskStatus } from "@palmagent/shared";
import type { EventRow, MessageState, PinkyToolRequest } from "../../../domain/models.js";

export interface PinkyLanguageStore {
  rememberedReplyLanguage(): string | undefined;
  rememberReplyLanguage(language: string | null, ts: number, room: string, key: number): boolean;
  getPinkyLanguage(): PinkyLanguage | undefined;
  setPinkyLanguage(language: PinkyLanguage, onlyIfUnset: boolean): void;
}

export interface TaskRepository extends MessageStateRepository, TaskHistoryReader {
  listMessageStates(): Iterable<[string, MessageState]>;
  messageTaskIds(): string[];
  getTask(id: string): TaskState | undefined;
  listTasks(status?: TaskStatus): TaskState[];
  searchPinkyMessages(room: string, query: string, before?: number): import("@palmagent/shared").PinkyMessageMatch[];
  savePinkyBinding(task: TaskState, expectedAccount: string): void;
  pinkyReminderState(id: string): Pick<TaskState, "pinkyReminderAt" | "pinkyReminders">;
  setPinkyReminder(id: string, at: number | null, endpoint?: string, replyTo?: PinkyReplyTarget, text?: string): void;
  nextPinkyReminder(): number | null;
  duePinkyReminders(now: number): (PinkyReminder & { id: string; endpoint: string | null })[];
  acknowledgePinkyReminder(id: string, at: number, replyToKey?: number): boolean;
  lastMessageImported(id: string, sessionId: string): boolean;
  lastAssistantMessageId(id: string): string | undefined;
  pinkyWorkerAnswers(id: string, runId: string): {
    eventId: number; questionId: string; question: string; answer: string; selected: string[];
  }[];
  pinkyBackgroundReply(id: string, runId: string): { replyTo?: PinkyReplyTarget; answered: boolean } | undefined;
  pinkyMessageKey(id: string, source: string): number | undefined;
  hasSessionImport(id: string, source: string): boolean;
  registerPinkyToolRequest(id: string, runId: string, key: number, device?: import("@palmagent/shared").PinkyDevice): void;
  pinkyRunSourceKey(id: string, runId: string): number | undefined;
  pinkyToolRequest(id: string, runId: string, key: number): PinkyToolRequest | undefined;
  recordPinkySchedule(id: string, runId: string, key: number, at: number, topic: string): void;
  pinkyUserMessageKey(id: string, messageId?: string): number | undefined;
  pinkySuggestionReceipts(id: string): { key: string; ts: number }[];
  recentPinkyNotes(id: string, scope: "cooldown" | "suggestions"): { text: string; ts: number }[];
  insertTask(task: TaskState): void;
  setSessionControl(id: string, control: TaskState["sessionControl"]): void;
  setTaskPin(id: string, pinned: boolean, now: number): number | undefined;
  setTaskPinOrder(pins: { taskId: string; pinnedAt: number }[], now: number): void;
  setProviderTitle(id: string, title: string | undefined, firstPrompt?: string): void;
  setTaskTitle(id: string, title: string, now: number): void;
  setTaskStatus(id: string, status: TaskStatus, interrupted: boolean, now: number): void;
  setTaskSession(id: string, sessionId: string, now: number): void;
  setTaskSettings(id: string, model: string | undefined, effort: string | undefined, permission: string, now: number): void;
  setTaskPrs(id: string, prs: PrRef[], now: number): void;
  setTaskPendingInput(id: string, pending: QuestionRequest | undefined, now: number): void;
  setTaskPendingApproval(id: string, pending: PermissionRequest | undefined, now: number): void;
  setTaskRawSeq(id: string, seq: number): void;
  getTaskRawSeq(id: string): number;
  replyPreviewMessage(taskId: string, key: number, path: string, kind: "image" | "html" | "file"): { id?: string } | undefined;
  revisedReplyOutputs(taskId: string, from: number, through: number): { key: number; id?: string; text: string; images: Set<string>; files: Set<string> }[];
  appendAgentEvents(taskId: string, events: AgentEvent[], rawSeq?: number, provider?: import("./event-batches.js").ProviderLine): EventRow[];
  importSessionEvents(task: TaskState, events: AgentEvent[], sourceIds?: string[], supplement?: { events: AgentEvent[]; ids: string[] }): EventRow[];
  inFlightTaskIds(): string[];
  resetInterruptedTasks(ids: string[], now: number): void;
  insertApproval(taskId: string, eventId: number | null, requestJson: string | null, decision: string, decidedAt: number): void;
  usageByAgent(): AgentUsage[];
  transaction<T>(work: () => T): T;
}

export interface MessageStateRepository {
  readonly isOpen: boolean;
  readonly inTransaction?: boolean;
  readMessageState(id: string): MessageState | undefined;
  readyMessageTaskIds(): string[];
  writeMessageState(id: string, state: MessageState): void;
}

export interface TaskHistoryReader {
  conversationSteps(taskId: string, key: number, after?: number): import("@palmagent/shared").ConversationSteps;
  conversationStepDetails(taskId: string, key: number, step: number, after?: number): import("@palmagent/shared").ConversationDetails;
  executionRecords(taskId: string, before?: number): import("@palmagent/shared").ExecutionRecords;
  executionRecordContent(taskId: string, key: number, version: string, offset: number): import("@palmagent/shared").ConversationContent;
  prepareConversation(taskId: string): void;
  conversationPage(taskId: string, before?: number): TaskHistoryResponse;
  conversationChanges(taskId: string, after: number, through?: number, afterKey?: number): TaskHistoryChangesResponse;
  conversationDetails(taskId: string, key: number, after?: number): import("@palmagent/shared").ConversationDetails;
  conversationContent(taskId: string, key: number, version: string, offset: number, member?: number): import("@palmagent/shared").ConversationContent;
  eventCursor(taskId?: string): number;
  historyPage(taskId: string, before: number, cursor?: number, includeActivityDetails?: boolean): TaskHistoryResponse;
  latestHistoryPage(taskId: string, includeActivityDetails?: boolean): TaskHistoryResponse;
  historyChanges(taskId: string, after: number, through?: number, includeActivityDetails?: boolean): TaskHistoryChangesResponse;
  activityDetails(taskId: string, from: number, through: number): TaskActivityDetailsResponse;
}


export type PinkyThreadStore = PinkyLanguageStore & Pick<TaskRepository,
  "savePinkyBinding" | "pinkyReminderState" | "setPinkyReminder" | "nextPinkyReminder" | "duePinkyReminders" |
  "acknowledgePinkyReminder" | "registerPinkyToolRequest" | "pinkyRunSourceKey" | "pinkyToolRequest" |
  "recordPinkySchedule" | "pinkyUserMessageKey">;
