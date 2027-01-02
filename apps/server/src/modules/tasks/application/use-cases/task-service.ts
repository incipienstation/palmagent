import type { PerformanceMeasurements } from "../../../../kernel/performance.js";
import { isPinkyThreadId, usesTemporaryCodexThread, pinkyReplyTarget, readPinkyReply, type PinkyReplyTarget, pinkySwitchUnavailable, agentMessageText, installationAccounts, taskAccount, type TaskAccountChange } from "@palmagent/shared";
import type { AccountProfiles } from "../ports/outbound/task-accounts.js";
import type { RetainedTurns, TaskMetadata, TaskAction } from "../ports/outbound/retained-turns.js";
import type { TaskTranscriptReader } from "../ports/outbound/transcript.js";
import type { TaskActivityReader } from "../ports/outbound/activity.js";
import type { TaskUsageReader } from "../ports/outbound/usage.js";
import type { MessageTiming } from "../ports/outbound/message-timing.js";
import { recoverTaskExecutions } from "./recover-tasks.js";
import { TaskExecution } from "./task-execution.js";
import { recentPinkyChat } from "../../domain/pinky-handoff.js";
import { pinkyText } from "../../domain/pinky-text.js";
import { taskNotificationText, type TaskNotification } from "../../domain/task-notification.js";
import { reviewProjects, projectNote, previousSuggestions, type ReviewProject } from "../../domain/pinky-suggestions.js";
import { turnFailed, type TurnEvidence } from "../../domain/turn-policy.js";
import type { TaskUseCases } from "../ports/inbound/task-use-cases.js";
import { AGENT_KINDS, AGENT_HOOK_STOPPED, isClosedTaskStatus, compactUnavailableReason, type CompactTaskRequest } from "@palmagent/shared";
import { sanitizeImages } from "../attachments/image-input.js";
import type { SkillContext, SkillSelection, VoiceClientTimings, VoiceContext } from "@palmagent/shared";
import { MessageController } from "./message-controller.js";
import type { SubmitMessage, MessageAction, MessageSettings } from "@palmagent/shared";
import type {
  DispatchSessionRequest, SessionHandoffResponse, AgentKind, AgentUsage, AnswerRequest, CreateRepoRequest, UpdateRepoRequest, CreateTaskRequest, InputAttachment, PrRef, Repo, SteerResponse, TaskState, TaskStatus,
} from "@palmagent/shared";
import { isPinkyHome, type PinkyChoice, type PinkyHomeRequest, type PinkyLanguage, PINKY_WORKSPACE_ID, DEFAULT_PERMISSION, receiptFromImagePath, taskTitle } from "@palmagent/shared";
import { decodeBase64 } from "../../../../kernel/binary.js";
import { ImageDeliveryReceipts } from "../attachments/image-delivery.js";
import { extractOutputImages, toolImagePayload } from "../attachments/output-images.js";
import type { AttachmentStorage, PreviewSession, TaskPreviewReader } from "../ports/outbound/attachments.js";
import type { PrStatusSink, TaskDefaults, TaskSupervisor, TaskWorktreeManager, TerminalTaskLifecycle } from "../ports/outbound/task-runtime.js";
import type { TaskAccountLimitReader, TaskSkillCatalog, TaskSkillEnvironment, TaskVoiceOperations } from "../../../agents/api.js";
import type { EventRow, TaskEventPublisher } from "../../../../kernel/events.js";
import type { IdentifierGenerator } from "../../../../kernel/identifiers.js";
import type { NativeSessionOperations } from "../ports/outbound/native-session.js";
import type { TaskSpaces } from "../ports/outbound/spaces.js";
import type { TaskPushNotifier } from "../ports/outbound/notifications.js";
import type { PinkyLanguageStore, TaskRepository } from "../ports/outbound/persistence.js";
import type { RawEvent, RunnerBackend } from "../../../agents/api.js";
import type { SharedSessionConnector, SharedSessionConnection, SharedSessionSnapshot } from "../../../agents/api.js";
import type { AgentEvent } from "@palmagent/shared";

import { ApplicationError } from "../../../../kernel/errors.js";
const badRequest = (m: string) => new ApplicationError("bad_request", m);
const notFound = (m: string) => new ApplicationError("not_found", m);
const conflict = (m: string) => new ApplicationError("conflict", m);
const replyFileKey = (key: number | string, path: string) => JSON.stringify(["file", key, path]);
const workerImageKey = (runId: string, path: string) => JSON.stringify(["pinky-worker", runId, path]);

function brainProvider(agent: AgentKind, device?: import("@palmagent/shared").PinkyDevice) {
  // Older clients omitted the selection, including when the previous toggle was off.
  const selected = device?.brain ?? "chat";
  const provider = selected === "chat" ? agent : selected;
  if (provider === "antigravity") throw badRequest("Choose Codex or Claude as your chat account under Agent & account.");
  return { provider, useChat: selected === "chat" };
}

function pinkyReplyPrompt(message: import("@palmagent/shared").PendingMessage, record?: import("@palmagent/shared").PinkyResult) {
  if (!message.replyTo) return message.text;
  const caption = agentMessageText(message.text, message.attachments ?? message.images, message.skills);
  return "Replying to this message in the room (quoted reference): " + JSON.stringify(record
    ? { ...message.replyTo, jobId: record.jobId, text: record.required, omitted: !!record.details.length } : message.replyTo) + "\n\n" + caption;
}

// The state machine + persistence + lifecycle glue. Everything agent-specific
// stays behind the injected execution backend — this file never branches on agent kind.
export class TaskService implements PrStatusSink {

  imageMeasurements?: PerformanceMeasurements;
  private readonly pendingImages = new Map<string, Promise<{ bytes: Uint8Array; mediaType: string }>>();
  private readonly deliveryReceipts = new ImageDeliveryReceipts();

  accountProfiles?: AccountProfiles;
  listAccounts() { return this.accountProfiles?.list() ?? installationAccounts(); }
  changeAccount(change: TaskAccountChange) {
    if (!this.accountProfiles) throw new ApplicationError("service_unavailable", "Account settings are unavailable.");
    if (change.action === "default") this.getRepo(change.repoId);
    this.accountProfiles.change(change);
  }
  providerHome(agent: AgentKind, accountId?: string): string {
    if (!accountId) return this.nativeSession.home(agent);
    const account = taskAccount(this.listAccounts(), agent, undefined, accountId);
    if (!account) throw badRequest("Choose an available account.");
    return this.accountProfiles?.directory(account.id) ?? this.nativeSession.home(agent);
  }

  providerAccountLimits(agent: AgentKind) {
    if (!this.accountLimitReader) throw new ApplicationError("service_unavailable", "Account limits are unavailable");
    return this.accountLimitReader.get(agent, this.providerHome(agent));
  }

  observeProviderAccountLimits(agent: AgentKind, listener: () => void) {
    if (!this.accountLimitReader) throw new ApplicationError("service_unavailable", "Account limits are unavailable");
    return this.accountLimitReader.observe(agent, this.providerHome(agent), listener);
  }

  observeAccountLimits(taskId: string, listener: () => void) {
    const task = this.getTask(taskId);
    if (!this.accountLimitReader) throw new ApplicationError("service_unavailable", "Account limits are unavailable");
    return this.accountLimitReader.observe(task.agent, task.sessionControl?.home ?? this.nativeSession.home(task.agent), listener);
  }

  cleanupTerminalWorktree(id: string) {
    const task = this.getTask(id);
    if (isClosedTaskStatus(task.status)) this.cleanupWorktree(task);
  }
  accountLimits(taskId: string) {
    const task = this.getTask(taskId);
    if (!this.accountLimitReader) throw new ApplicationError("service_unavailable", "Account limits are unavailable");
    return this.accountLimitReader.get(task.agent, task.sessionControl?.home ?? this.nativeSession.home(task.agent));
  }

  readAttachment(taskId: string, attachmentId: string) {
    this.getTask(taskId);
    return this.attachments.read(taskId, attachmentId);
  }

  async readTaskFile(taskId: string, requestedPath: string) {
    const task = this.getTask(taskId);
    if (!this.taskPreviews) throw new ApplicationError("service_unavailable", "File preview unavailable");
    return this.taskPreviews.readFile(task.worktreePath, requestedPath);
  }

  private captureFile(task: TaskState, key: number, path: string, messageId?: string) {
    const worker = messageId?.startsWith("pinky-note:worker:") ? messageId.slice("pinky-note:worker:".length) : undefined;
    const snapshot = replyFileKey(worker ?? key, path);
    const stored = this.attachments.replyFile(task.taskId, snapshot);
    if (stored) return stored;
    // A missing worker result must never resolve relative to the chat's cwd.
    const bytes = this.taskPreviews!.readReplyFile(worker ? undefined : task.worktreePath, path,
      worker ? undefined : this.previewSession(task));
    if (!bytes) return;
    this.attachments.saveReplyFile(task.taskId, snapshot, bytes);
    return this.attachments.replyFile(task.taskId, snapshot);
  }

  private linkedFile(task: TaskState, path: string, message?: number) {
    if (message === undefined) return;
    const reply = this.db.replyPreviewMessage(task.taskId, message, path, "file");
    if (!reply) return;
    return this.captureFile(task, message, path, reply.id);
  }

  async inspectTaskFile(taskId: string, path: string, message?: number) {
    const task = this.getTask(taskId);
    if (!this.taskPreviews) throw new ApplicationError("service_unavailable", "File information unavailable");
    return this.taskPreviews.inspectFile(task.worktreePath, path, this.linkedFile(task, path, message));
  }

  async downloadTaskFile(taskId: string, path: string, revision: string, message?: number) {
    const task = this.getTask(taskId);
    if (!this.taskPreviews) throw new ApplicationError("service_unavailable", "File download unavailable");
    return this.taskPreviews.downloadFile(task.worktreePath, path, revision, this.linkedFile(task, path, message));
  }

  private previewSession(task: TaskState) {
    return task.sessionControl && task.sessionId
      ? { agent: task.agent, home: task.sessionControl.home, sessionId: task.sessionId } : undefined;
  }

  async readTaskVisualization(taskId: string, requestedPath: string, message?: number) {
    const task = this.getTask(taskId);
    if (!this.taskPreviews) throw new ApplicationError("service_unavailable", "Visualization preview unavailable");
    try {
      return await this.taskPreviews.readVisualization(task.worktreePath, requestedPath, this.previewSession(task));
    } catch (error) {
      if (!(error instanceof ApplicationError) || error.code !== "not_found" || message === undefined
        || !this.db.replyPreviewMessage(taskId, message, requestedPath, "html")) throw error;
      return this.taskPreviews.readReplyVisualization(requestedPath);
    }
  }

  async readTaskImage(taskId: string, requestedPath: string, message?: number) {
    const task = this.getTask(taskId);
    // A filename can be reused in another reply. Keep immutable snapshots scoped to the message.
    const snapshot = message === undefined ? undefined : JSON.stringify([message, requestedPath]);
    const stored = snapshot && this.attachments.deliveredImageId(taskId, snapshot);
    if (stored) return this.attachments.read(taskId, stored);
    let delivered = requestedPath.startsWith("/") && this.attachments.deliveredImageId(taskId, requestedPath);
    // Some providers omit shell stdout from their history. A scoped staged receipt
    // can still be claimed when its image is first opened.
    const receipt = !delivered && receiptFromImagePath(requestedPath);
    if (receipt && task.sessionId && task.worktreePath) {
      this.claimImage(task, task.sessionId, receipt);
      delivered = this.attachments.deliveredImageId(taskId, requestedPath);
    }
    if (delivered) return this.attachments.read(taskId, delivered);
    if (!this.taskPreviews) throw new ApplicationError("service_unavailable", "Task image reading is unavailable");
    if (!snapshot || message === undefined) return this.taskPreviews.readImage(task.worktreePath, requestedPath, this.previewSession(task));
    return this.captureReplyImage(task, message, requestedPath, snapshot);
  }

  // Capture before publication. The stored reply supplies path authority; image
  // inspection and native transcript availability are not delivery requirements.
  private async captureReplyImage(task: TaskState, key: number, path: string, snapshot: string) {
    const pendingKey = JSON.stringify([task.taskId, task.sessionId, snapshot]);
    const pending = this.pendingImages.get(pendingKey);
    if (pending) return pending;
    const finish = this.imageMeasurements?.beginOperation("image.capture", this.pendingImages.size + 1);
    const session = this.previewSession(task);
    const cwd = task.worktreePath, previews = this.taskPreviews!;
    const capture = async () => {
      const reply = this.db.replyPreviewMessage(task.taskId, key, path, "image");
      const id = reply?.id;
      const worker = id?.startsWith("pinky-note:worker:")
        ? this.attachments.deliveredImageId(task.taskId, workerImageKey(id.slice("pinky-note:worker:".length), path)) : undefined;
      let image;
      try {
        image = worker ? this.attachments.read(task.taskId, worker) : previews.readImage(cwd, path, session);
      } catch (error) {
        if (worker || !(error instanceof ApplicationError) || error.code !== "not_found" || !reply || !previews.readReplyImage) throw error;
        image = previews.readReplyImage(path);
      }
      this.attachments.savePreview(task.taskId, snapshot, image.bytes);
      return image;
    };
    const result = capture();
    this.pendingImages.set(pendingKey, result);
    try {
      const image = await result;
      finish?.("success");
      return image;
    } catch (error) {
      finish?.(error instanceof ApplicationError && error.code === "not_found" ? "unavailable"
        : error instanceof ApplicationError && ["payload_too_large", "unsupported_media_type"].includes(error.code) ? "rejected" : "error");
      throw error;
    } finally { this.pendingImages.delete(pendingKey); }
  }

  conversationSteps(taskId: string, key: number, after?: number) {
    this.getTask(taskId);
    if (!this.transcriptReader) return this.db.conversationSteps(taskId, key, after);
    this.db.prepareConversation(taskId);
    return this.transcriptReader.conversationSteps(taskId, key, after);
  }
  conversationStepDetails(taskId: string, key: number, step: number, after?: number) {
    this.getTask(taskId); return this.db.conversationStepDetails(taskId, key, step, after);
  }
  executionRecords(taskId: string, before?: number) {
    this.getTask(taskId); return this.db.executionRecords(taskId, before);
  }
  executionRecordContent(taskId: string, key: number, version: string, offset: number) {
    this.getTask(taskId); return this.db.executionRecordContent(taskId, key, version, offset);
  }

  conversationPage(taskId: string, before?: number) {
    this.getTask(taskId);
    if (!this.transcriptReader) return this.db.conversationPage(taskId, before);
    this.db.prepareConversation(taskId);
    return this.transcriptReader.conversationPage(taskId, before);
  }
  conversationChanges(taskId: string, after: number, through?: number, afterKey?: number) {
    this.getTask(taskId);
    if (through !== undefined && through < after) throw badRequest("through must be at least after");
    if (!this.transcriptReader) return this.db.conversationChanges(taskId, after, through, afterKey);
    this.db.prepareConversation(taskId);
    return this.transcriptReader.conversationChanges(taskId, after, through, afterKey);
  }
  conversationDetails(taskId: string, key: number, after?: number) {
    this.getTask(taskId);
    return this.db.conversationDetails(taskId, key, after);
  }
  conversationContent(taskId: string, key: number, version: string, offset: number, member?: number) {
    this.getTask(taskId);
    return this.db.conversationContent(taskId, key, version, offset, member);
  }

  eventCursor(taskId?: string): number { return this.db.eventCursor(taskId); }

  taskHistory(taskId: string, before?: number, includeActivityDetails = true) {
    this.getTask(taskId);
    return before === undefined
      ? this.db.latestHistoryPage(taskId, includeActivityDetails)
      : this.db.historyPage(taskId, before, this.db.eventCursor(taskId), includeActivityDetails);
  }

  taskHistoryChanges(taskId: string, after: number, through?: number, includeActivityDetails = true) {
    this.getTask(taskId);
    if (through !== undefined && through < after) throw badRequest("through must be at least after");
    return this.db.historyChanges(taskId, after, through, includeActivityDetails);
  }

  taskActivityDetails(taskId: string, from: number, through: number) {
    this.getTask(taskId);
    if (from > through) throw badRequest("through must be at least from");
    return this.activityReader.activityDetails(taskId, from, through);
  }

  pinkyToolDirectory?: string;
  pinkyResult?: (room: string, ref: string | number) => import("@palmagent/shared").PinkyResult | undefined;
  hasPinkyWork?: (room: string) => boolean;
  pinkyPreferences?: PinkyLanguageStore;
  pinkyLanguage(): PinkyLanguage | undefined {
    const base = this.pinkyPreferences?.rememberedReplyLanguage()?.split("-")[0];
    return base === "en" || base === "ko" ? base : this.pinkyPreferences?.getPinkyLanguage();
  }
  setPinkyLanguage(language: PinkyLanguage, onlyIfUnset = false): void {
    if (!this.pinkyPreferences) throw new ApplicationError("service_unavailable", "Pinky preferences are unavailable.");
    if (onlyIfUnset) this.pinkyPreferences.setPinkyLanguage(language, true);
    else this.pinkyPreferences.rememberReplyLanguage(language, Date.now(), "legacy-settings", 0);
  }
  pinkySource?: Pick<TaskService, "listRepos" | "pinkyProjects" | "searchPinkyMessages">;
  pinkyProjects(): TaskState[] { return [...this.cache.values()].filter(task => !task.origin); }
  pinkyHome() {
    return this.listPinkyThreads().find(task => isPinkyHome(task.taskId) && !isClosedTaskStatus(task.status));
  }

  searchPinkyMessages(query: string, before?: { room: string; key: number }): import("@palmagent/shared").PinkyMessageMatch[] {
    // The main store owns legacy Pinky rooms. Never search ordinary Tasks.
    const matches = this.pinkySource?.searchPinkyMessages(query, before) ?? [];
    const rooms = this.listPinkyThreads().sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    for (const { taskId, lastActivityAt } of rooms) {
      if (matches.length >= 20 && lastActivityAt < matches[19].ts) break;
      matches.push(...this.db.searchPinkyMessages(taskId, query, before?.room === taskId ? before.key : undefined));
      matches.sort((a, b) => b.ts - a.ts || b.key - a.key);
      matches.splice(20);
    }
    return matches;
  }

  recallPinkyMessages(id: string, runId: string, input: { requestKey: number; query: string }) {
    this.activePinkyToolRequest(id, runId, input.requestKey);
    return this.searchPinkyMessages(input.query, { room: id, key: input.requestKey }).slice(0, 6)
      .map(({ role, text, ts, quote }) => ({ role, text, ts, quote }));
  }

  listPinkyThreads(): TaskState[] { return [...this.cache.values()].filter(task => task.origin === "pinky"); }
  private shuttingDown = false;
  sharedSessions?: SharedSessionConnector;
  private readonly titleReads = new AbortController();
  private readonly pendingTitleReads = new Map<string, symbol>();
  private sharedConnections = new Map<string, SharedSessionConnection>();
  private sharedRefreshing = new Map<string, Promise<void>>();
  private sharedSending = new Set<string>();
  private sharedRetryAt = new Map<string, number>();
  private sharedTurns = new Map<string, string>();
  private sharedTerminal = new Map<string, boolean>();
  beginShutdown(): void {
    this.shuttingDown = true;
    this.titleReads.abort();
    this.execution.close();
    this.sideChats?.close();
    for (const connection of this.sharedConnections.values()) connection.close();
    this.sharedConnections.clear();
    this.messages.close();
    this.voice?.close();
    this.attachments.close();
  }

  private cache = new Map<string, TaskState>(); // live mirror of the tasks table
  private pendingSteer = new Map<string, { text: string; images: InputAttachment[] }[]>(); // codex steer → next-turn queue
  private stopping = new Set<string>(); // user-requested stop → settle idle(interrupted), not failed
  private steerRestart = new Set<string>(); // steer changed model/effort → interrupt was deliberate, not a failure
  private readonly execution: TaskExecution;
  readonly messages: MessageController;
  sideChats?: import("../../../agents/api.js").SideChatOperations;
  private sideChatOperations(id: string, writable = false) {
    const task = this.getTask(id);
    if (task.agent !== "codex") throw badRequest("Side chat is available only for Codex.");
    if (!this.sideChats) throw new ApplicationError("service_unavailable", "Side chat is unavailable.");
    if (writable && (this.shuttingDown || this.updating || isClosedTaskStatus(task.status)))
      throw conflict("Side chat is unavailable while this task is closed or the server is restarting.");
    return this.sideChats;
  }
  getSideChat(id: string) { return this.sideChatOperations(id).get(id); }
  openSideChat(id: string) {
    const operations = this.sideChatOperations(id, true), task = this.getTask(id);
    if (task.origin === "pinky") throw conflict("Side chat is unavailable in Pinky.");
    if (!task.sessionId) throw conflict("Wait for the Codex session to start before opening side chat.");
    const env = this.skillEnvironment({ taskId: id });
    return operations.open({ taskId: id, sessionId: task.sessionId, home: env.home, cwd: env.cwd });
  }
  sendSideChat(id: string, message: import("@palmagent/shared").SideChatSend) {
    return this.sideChatOperations(id, true).send(id, message);
  }
  stopSideChat(id: string, sessionId: string) { return this.sideChatOperations(id).stop(id, sessionId); }
  endSideChat(id: string, sessionId: string) { return this.sideChatOperations(id).end(id, sessionId); }
  startVoice(context: VoiceContext, sdp: string, signal?: AbortSignal) {
    if (this.shuttingDown || this.updating) throw new ApplicationError("service_unavailable", "Voice input is unavailable while restarting.");
    if (!this.voice) throw new ApplicationError("service_unavailable", "Voice input is unavailable");
    const task = context.taskId ? this.getTask(context.taskId) : undefined;
    if (task && !task.worktreePath) throw conflict("The task working directory is unavailable.");
    const repoId = task?.repoId ?? (context.repoId && this.getRepo(context.repoId).id);
    if (!repoId) throw badRequest("Choose a task or Space for voice input.");
    // Auto preserves the exact login of an existing Codex session, including legacy profiles.
    if (!context.voiceAccountId && task?.agent === "codex") {
      return this.voice.start(task.sessionControl?.home ?? this.nativeSession.home("codex"), sdp, signal);
    }
    const selected = context.voiceAccountId ?? (context.agent === "codex" ? context.accountId : undefined);
    const account = taskAccount(this.listAccounts(), "codex", repoId, selected);
    if (!account) throw badRequest("Choose an available Codex account in Settings → Voice input account.");
    const home = this.accountProfiles?.directory(account.id) ?? this.nativeSession.home("codex");
    return this.voice.start(home, sdp, signal);
  }
  touchVoice(id: string): void {
    if (!this.voice) throw new ApplicationError("service_unavailable", "Voice input is unavailable");
    this.voice.touch(id);
  }
  stopVoice(id: string, timings?: VoiceClientTimings): void {
    if (!this.voice) throw new ApplicationError("service_unavailable", "Voice input is unavailable");
    this.voice.stop(id, timings);
  }
  resumeQueue(id: string) { return this.messages.resume(id); }
  private skillEnvironment(context: SkillContext): TaskSkillEnvironment {
    if (context.taskId) {
      const task = this.getTask(context.taskId);
      if (!task.worktreePath) throw conflict("The task working directory is unavailable.");
      return { agent: task.agent, cwd: task.worktreePath, home: task.sessionControl?.home ?? this.nativeSession.home(task.agent) };
    }
    if (!context.repoId || !context.agent) throw badRequest("Select a repository and agent.");
    return { agent: context.agent, cwd: this.getRepo(context.repoId).path, home: this.providerHome(context.agent, context.accountId) };
  }
  async availableSkills(context: SkillContext) {
    const env = this.skillEnvironment(context);
    try {
      if (!this.skillCatalog) throw new Error("Skill discovery is unavailable");
      return await this.skillCatalog.list(env);
    }
    catch (error) { throw new ApplicationError("service_unavailable", error instanceof Error ? error.message : "Skills are unavailable."); }
  }
  async resolveSkills(context: SkillContext, skills?: SkillSelection[]) {
    if (!skills?.length) return undefined;
    const env = this.skillEnvironment(context);
    try {
      if (!this.skillCatalog) throw new Error("Skill selection is unavailable");
      return await this.skillCatalog.resolve(env, skills);
    }
    catch (error) { throw conflict(error instanceof Error ? error.message : "Choose the skill again."); }
  }

  readonly attachments: AttachmentStorage;
  voice?: TaskVoiceOperations;
  skillCatalog?: TaskSkillCatalog;

  constructor(
    private readonly timing: MessageTiming,
    private readonly db: TaskRepository,
    private readonly hub: TaskEventPublisher,
    private readonly supervisor: TaskSupervisor,
    private readonly backend: RunnerBackend,
    private readonly worktrees: TaskWorktreeManager,
    attachments: AttachmentStorage,
    private readonly spaces: TaskSpaces,
    private readonly nativeSession: NativeSessionOperations,
    private readonly ids: IdentifierGenerator,
    private readonly push?: TaskPushNotifier,
    private readonly maintenance: () => boolean = () => false,
    private readonly defaults: TaskDefaults = { model: {}, effort: {} },
    private readonly taskPreviews?: TaskPreviewReader,
    private readonly terminalLifecycle?: TerminalTaskLifecycle,
    private readonly requestPrRefresh?: (taskId: string) => void,
    voice?: TaskVoiceOperations,
    skillCatalog?: TaskSkillCatalog,
    private readonly accountLimitReader?: TaskAccountLimitReader,
    private readonly usageReader: TaskUsageReader = db,
    private readonly activityReader: TaskActivityReader = db,
    private readonly transcriptReader?: TaskTranscriptReader,
    private readonly retainedTurns?: RetainedTurns,
  ) {
    this.attachments = attachments;
    this.voice = voice;
    this.skillCatalog = skillCatalog;
    this.messages = new MessageController(db, {
      assertWritable: (id, state, input) => {
        this.assertTaskAdmission();
        const task = this.cachedTask(id);
        if (retainedTurns) {
          retainedTurns.taskAction(id, { action: "write", connected: this.sharedConnected(task), handle: this.supervisor.has(id),
            account: input?.expectedAccountId, permission: input?.settings?.permission !== undefined, now: this.timing.now() });
          return;
        }
        this.assertSessionOwnership(task);
        if ((state ?? this.messages.state(id)).compaction?.status === "running") throw conflict("Wait for context compaction to finish.");
        if (isClosedTaskStatus(task.status)) throw conflict("This task is closed.");
      },
      validateSubmission: (id, req) => {
        const task = this.cachedTask(id);
        if (task.origin === "pinky") brainProvider(task.agent, req.pinkyDevice);
        if (req.pinkyDevice && task.origin !== "pinky") throw badRequest("Reminder settings belong to a Pinky conversation.");
        if (!retainedTurns && req.expectedAccountId && req.expectedAccountId !== (task.sessionControl?.accountId ?? "local-" + task.agent))
          throw conflict("The coding account changed. Review the destination and send again.");
        if (!retainedTurns && task.sessionControl?.owner === "shared" && req.settings?.permission !== undefined) throw conflict("Change the shared session permissions in the local CLI.");
        if (req.replyToKey !== undefined) {
          if (task.origin !== "pinky") throw badRequest("Replies belong to a Pinky conversation.");
          const target = this.pinkyReply(id, req.replyToKey);
          if (!target) throw badRequest("This message is unavailable for reply.");
          return target;
        }
      },
      maintenance: () => this.updating,
      canStart: (id) => {
        const task = this.cache.get(id);
        return !this.shuttingDown && !this.updating && !!task
          && (!task.sessionControl || task.sessionControl.owner === "palmagent" || this.sharedConnected(task))
          && ["idle", "failed"].includes(task.status) && !this.supervisor.has(id);
      },
      settings: (id) => {
        const task = this.cachedTask(id);
        return { model: task.model ?? "", effort: task.effort ?? "", permission: task.permission };
      },
      start: (id, message) => {
        const task = this.getTask(id);
        const shared = task.origin !== "pinky" && task.sessionControl?.owner === "shared";
        const images = this.attachments.load(id, message.attachments, shared ? undefined : "execution") ?? message.images;
        if (shared) {
          this.sharedTerminal.delete(id); this.sharedTurns.delete(id);
          this.messages.beginRun(id, message.id);
          this.messages.startingRuntime(id);
          this.transition(task, "running", { interrupted: false });
          void this.sendShared(task, pinkyReplyPrompt(message), images, message.id, message.skills, { model: message.settings?.model, effort: message.settings?.effort }).then(status => {
            if (this.shuttingDown) return;
            if (status === "delivered" || this.messages.state(id).messages.find(entry => entry.id === message.id)?.status === "delivered") this.messages.delivered(id, message.id);
            else { this.messages.deliveryFailed(id, message.id, status); this.messages.finish(id, true, false); this.transition(task, "idle", { interrupted: true }); }
          });
          return;
        }
        this.applySettings(task, message.settings?.model, message.settings?.effort, message.settings?.permission);
        this.emitSynthetic(task, { subtype: "followup", replyTo: message.replyTo, text: message.text, authoredText: message.authoredText, imageOnly: message.imageOnly, messageId: message.id, images: message.attachments?.length ?? message.images?.length, attachments: message.attachments, skills: message.skills });
        void this.execution.run(task, pinkyReplyPrompt(message,
          task.origin === "pinky" && message.replyTo ? this.pinkyResult?.(id, message.replyTo.key) : undefined), task.sessionId, images, message.id, message.skills, undefined, message.pinkyDevice);
      },
      steer: async (id, message) => {
        const task = this.getTask(id), handle = this.supervisor.get(id);
        if (task.origin === "pinky") return "rejected";
        if (task.sessionControl?.owner === "shared") return this.sendShared(task, pinkyReplyPrompt(message), this.attachments.load(id, message.attachments) ?? message.images, message.id, message.skills);
        if (task.status !== "running" || this.stopping.has(id) || !handle?.send) return "rejected";
        this.emitSynthetic(task, { subtype: "steer", replyTo: message.replyTo, text: message.text, authoredText: message.authoredText, imageOnly: message.imageOnly, messageId: message.id, images: message.attachments?.length ?? message.images?.length, attachments: message.attachments, skills: message.skills });
        try {
          const skills = await this.resolveSkills({ taskId: id }, message.skills);
          if (this.supervisor.get(id) !== handle || task.status !== "running") return "rejected";
          const images = this.attachments.load(id, message.attachments, "execution") ?? message.images;
          return handle.send(agentMessageText(message.text, images, skills), images, message.id, skills);
        } catch { return "rejected"; }
      },
      changed: id => this.broadcastTask(id),
    }, attachments, ids, timing, retainedTurns);
    this.execution = new TaskExecution(db, supervisor, backend, this.messages, {
      pinkyTurnSource: (id, messageId, recoveringRun) => {
        const background = recoveringRun ? this.db.pinkyBackgroundReply(id, recoveringRun) : undefined;
        const key = (recoveringRun ? this.db.pinkyRunSourceKey(id, recoveringRun) : undefined) ?? this.db.pinkyUserMessageKey(id, messageId);
        if (!key) return;
        // History and tools need every request key. Only an explicit reply carries a quote.
        return { requestKey: key, replyTo: background ? background.replyTo : this.pinkyReply(id, key, true) };
      },
      pinkyContext: (task, before, runId, device) => {
        const source = this.pinkySource ?? this;
        const spaces = source.listRepos().map(({ id, name, path }) => ({ id, name, path }));
        const tasks = source.pinkyProjects().map(other => ({
          title: taskTitle(other), space: other.repoId, status: other.status, updatedAt: other.lastActivityAt,
          url: "/#/task/" + encodeURIComponent(other.taskId), directory: other.worktreePath,
        }));
        const index = this.nativeSession.writePinkyIndex(task.taskId, { spaces, tasks });
        const directories = spaces.map(space => space.path);
        if (task.repoId !== PINKY_WORKSPACE_ID) directories.push(this.nativeSession.pinkyWorkspace(task.taskId));
        const { provider, useChat } = brainProvider(task.agent, device);
        const directory = this.pinkyToolDirectory;
        if (!directory || !before) throw conflict("Pinky Brain requires a current message.");
        this.db.registerPinkyToolRequest(task.taskId, runId, before, device);
        const history = recentPinkyChat(this.db.conversationPage(task.taskId, before).transcript, !isPinkyThreadId(task.taskId),
          job => this.pinkyResult?.(task.taskId, job));
        return { directory, directories, brain: {
          provider, index, requestKey: before, timeZone: device?.timeZone, history: history ?? [],
          language: this.pinkyPreferences?.rememberedReplyLanguage(),
          home: useChat && task.sessionControl?.home ? task.sessionControl.home : this.nativeSession.home(provider),
          model: useChat ? task.model : undefined,
        } };
      },
      restarting: id => this.steerRestart.has(id),
      startRetained: retainedTurns && ((task, runId) => {
        const now = this.timing.now();
        retainedTurns.start(task.taskId, runId, now);
        Object.assign(task, { status: "running", interrupted: false, updatedAt: now });
        this.broadcastTask(task.taskId);
      }),
      transition: (task, status, opts) => this.transition(task, status, opts),
      resolveSkills: (taskId, skills) => this.resolveSkills({ taskId }, skills),
      error: (task, message) => this.emitSynthetic(task, { subtype: "error", message }),
      sessionMismatch: id => { this.pendingSteer.delete(id); this.persistControl(id); },
      textDetails: task => this.hub.hasEventListeners !== false || this.deliveryReceipts.hasTail(task.taskId),
      committed: (task, { ts, rows, capture }) => {
        task.lastActivityAt = ts;
        if (this.shuttingDown) return;
        const events = rows?.map(({ body }) => ({ ...JSON.parse(body) as RawEvent, agent: task.agent, ts }));
        if (events) this.acceptDeliveredImages(task, events);
        if (capture !== undefined) this.captureCommittedReply(task, capture);
        if (!rows || !events) return;
        const assigned = rows.map(({ id, seq }, i) => ({ id, seq, event: events[i] }));
        if (events[0].kind === "assistant_text") {
          for (const row of assigned) this.hub.emitEvent(row);
        } else this.afterCommit(task, assigned);
      },
      event: (task, event, rawSeq, replayed) => this.onRaw(task, event, rawSeq, replayed),
      finished: (task, evidence) => this.finishTurn(task, evidence),
    }, retainedTurns);
  }

  async resolveMessageSkills(id: string, req: SubmitMessage) {
    // A retry asks for the existing receipt even if the plugin was removed
    // after delivery. Do not turn an acknowledged send into a new intent.
    this.getTask(id);
    const old = this.db.readMessageState(id)?.messages.find(message => message.id === req.clientMessageId);
    if (old) {
      if (JSON.stringify(old.skills?.map(skill => skill.id) ?? []) !== JSON.stringify(req.skills?.map(skill => skill.id) ?? [])) {
        throw conflict("This message ID was already used with different content.");
      }
      return old.skills;
    }
    return this.resolveSkills({ taskId: id }, req.skills);
  }

  submitMessage(id: string, req: SubmitMessage) { return this.messages.submit(id, { ...req, images: sanitizeImages(req.images) }); }
  messageAction(id: string, messageId: string, req: MessageAction) {
    return this.messages.action(id, messageId, req.action === "save" ? { ...req, images: sanitizeImages(req.images) } : req);
  }

  get executionProtocol(): number | undefined { return this.backend.independent ? 1 : undefined; }

  compact(id: string, request: CompactTaskRequest): TaskState {
    this.assertTaskAdmission();
    const task = this.getTask(id);
    this.assertSessionOwnership(task);
    const state = this.messages.state(id);
    // Lost acknowledgements can be retried without compacting a second time.
    if (state.compaction?.requestId === request.requestId) return task;
    if (state.revision !== request.expectedRevision) throw conflict("The session changed. Try context compaction again.");
    const reason = compactUnavailableReason(task);
    if (reason) throw conflict(reason);
    if (this.supervisor.has(id)) throw conflict("Available after the response finishes.");
    this.emitSynthetic(task, { subtype: "compaction_requested" });
    void this.execution.run(task, "", task.sessionId, undefined, undefined, undefined, request.requestId);
    return this.getTask(id);
  }

  get updating(): boolean { return this.maintenance(); }

  private assertTaskAdmission(): void {
    if (this.updating || this.shuttingDown) throw new ApplicationError("update_in_progress", "Palmagent is updating. Try starting the task again shortly.");
  }

  // Hydrate from DB and run restart recovery. Turns still alive in the runner
  // daemon are REATTACHED (they survived the deploy); the rest are reset to
  // idle(interrupted) so they can be resumed off the transcript. With the
  // in-process backend nothing is ever live → every in-flight task resets,
  // exactly the pre-daemon behavior.
  async init(): Promise<void> {
    for (const t of this.db.listTasks()) {
      this.cache.set(t.taskId, t);
      const control = this.backend.loadControl?.(t.taskId);
      if (control?.stopping) this.stopping.add(t.taskId);
      if (control?.steerRestart) this.steerRestart.add(t.taskId);
      if (control?.pendingSteer.length) this.pendingSteer.set(t.taskId, control.pendingSteer);
    }

    const shared = [...this.cache.values()].filter(task => task.sessionControl?.owner === "shared");
    const { reattached, recovered } = await this.recoverExecutions();
    this.attachments.start();
    for (const { taskId, revision, sessionId } of this.retainedTurns?.replyCaptures() ?? []) {
      const task = this.cache.get(taskId);
      if (task && (task.sessionId ?? null) === sessionId) this.captureCommittedReply(task, revision, true);
      else this.retainedTurns!.captured(taskId, revision);
    }
    for (const task of shared) {
      task.sessionControl = { ...task.sessionControl!, connection: "reconnecting" };
      this.metadata.setSessionControl(task.taskId, task.sessionControl);
    }
    if (reattached.length) {
      console.log(`[recovery] reattached ${reattached.length} live turn(s) from the execution backend`);
    }
    if (recovered.length) {
      console.log(`[recovery] reset ${recovered.length} in-flight task(s) to idle(interrupted)`);
    }
    for (const task of shared) void this.refreshShared(task);
    this.messages.restore();
    this.hub.emitTasks(this.listTasks());
    void this.refreshProviderTitles([...this.cache.values()].filter(task => !task.title && task.sessionControl?.owner !== "shared"));
  }

  private recoverPinkyOutcome(id: string, runId: string | null) {
    const task = this.cache.get(id);
    if (!runId || task?.origin !== "pinky" || !task.interrupted || this.stopping.has(id)) return;
    const background = this.db.pinkyBackgroundReply(id, runId);
    if (background) {
      const text = pinkyText[this.pinkyLanguage() ?? "en"].unconfirmed;
      if (this.postPinkyMessage(task, "outcome:" + runId, text, this.timing.now(), background.replyTo))
        this.notifyPinkyOutcome(id, runId, text);
    }
  }

  private async recoverExecutions() {
    if (!this.retainedTurns) return recoverTaskExecutions(this.db, this.backend, this.cache, {
      reattach: task => this.execution.reattach(task),
      recoverMessages: (id, live) => {
        if (!live) this.recoverPinkyOutcome(id, this.messages.state(id).runId);
        this.messages.recover(id, live);
      },
      now: () => this.timing.now(),
    });
    try {
      const result = this.retainedTurns.recover(await this.backend.listLive(), id => {
        const task = this.cache.get(id);
        if (!task) throw new Error("Task disappeared during recovery");
        this.execution.reattach(task);
      }, this.timing.now(), !this.backend.independent);
      for (const id of result.recovered) {
        this.cache.set(id, this.db.getTask(id)!);
        this.recoverPinkyOutcome(id, result.interruptedRuns?.[id] ?? null);
      }
      return result;
    } catch (error) {
      // Discard any callbacks queued by handles installed before the failure.
      this.execution.close();
      throw error;
    }
  }

  // ---- repos ----
  createRepo(req: CreateRepoRequest): Promise<Repo> { return this.spaces.createRepo(req); }
  updateRepo(id: string, req: UpdateRepoRequest): Repo { return this.spaces.updateRepo(id, req); }
  deleteRepo(id: string): Repo { return this.spaces.deleteRepo(id); }
  listRepos(): Repo[] { return this.spaces.listRepos(); }
  findRepo(id: string): Repo | undefined { return this.spaces.findRepo(id); }
  getRepo(id: string): Repo { return this.spaces.getRepo(id); }
  spaceRemoved(id: string): void {
    this.attachments.prune();
    const removed = [...this.cache.values()].filter(task => task.repoId === id).map(task => task.taskId);
    for (const taskId of removed) this.cache.delete(taskId);
    if (removed.length) this.hub.emitTaskChanges([], removed);
  }

  // ---- tasks (read) ----
  listTasks(status?: TaskStatus): TaskState[] {
    for (const [id, state] of this.db.listMessageStates()) {
      const task = this.cache.get(id);
      if (task && (!status || task.status === status) && state.revision > 0) task.messageQueue = this.messages.storedSnapshot(state);
    }
    return [...this.cache.values()].filter(task => (this.pinkySource || !task.origin) && (!status || task.status === status)).sort((a, b) => a.createdAt - b.createdAt);
  }
  private cachedTask(id: string): TaskState {
    const t = this.cache.get(id);
    if (!t) throw notFound(`no such task: ${id}`);
    return t;
  }
  getTask(id: string): TaskState { return this.withMessageQueue(this.cachedTask(id)); }
  private withMessageQueue(t: TaskState): TaskState {
    const queue = this.messages.snapshot(t.taskId);
    if (queue.revision > 0) t.messageQueue = queue;
    return t;
  }

  private assertSessionOwnership(task: TaskState): void {
    if (task.sessionControl?.owner === "shared") {
      if (!this.sharedConnected(task)) throw conflict("The shared session is reconnecting. Your draft is preserved.");
      return;
    }
    if (task.sessionControl && task.sessionControl.owner !== "palmagent") {
      throw conflict("This session is controlled in a local shell. Dispatch it back after closing the local CLI.");
    }
  }

  private pinkyReply(id: string, key: number, explicitOnly = false): PinkyReplyTarget | undefined {
    const row = this.db.conversationPage(id, key + 1).transcript?.at(-1);
    if (row?.key !== key || row.type !== "message") return;
    if (explicitOnly && (row.item.kind !== "status" || !readPinkyReply((row.item.event.payload as Record<string, unknown>)?.replyTo))) return;
    return pinkyReplyTarget(row.item, !isPinkyThreadId(id));
  }

  private activePinkyToolRequest(id: string, runId: string, key: number) {
    this.assertTaskAdmission();
    const task = this.getTask(id);
    if (task.origin !== "pinky" || isClosedTaskStatus(task.status) || this.messages.state(id).runId !== runId)
      throw conflict("This Pinky turn is no longer active.");
    const request = this.db.pinkyToolRequest(id, runId, key);
    if (!request) throw badRequest("Use the request key for this message.");
    return { task, request };
  }

  beginPinkyBackgroundWork(id: string, runId: string, input: import("@palmagent/shared").PinkyBackground) {
    const task = this.cachedTask(id);
    if (task.origin !== "pinky" || isClosedTaskStatus(task.status) || this.messages.state(id).runId !== runId || this.stopping.has(id))
      throw conflict("This Pinky turn is no longer active.");
    const key = this.db.pinkyRunSourceKey(id, runId);
    if (!key) throw conflict("This run has no message in the conversation.");
    this.postPinkyMessage(task, "working:" + runId, input.message, this.timing.now(), this.pinkyReply(id, key, true));
    return { recorded: true };
  }

  savePinkyMemory?: (input: import("@palmagent/shared").PinkyRemember, receipt: string, at: number) => string;

  updatePinkyMemory(id: string, runId: string, input: import("@palmagent/shared").PinkyRemember) {
    const { request } = this.activePinkyToolRequest(id, runId, input.requestKey);
    if (!request.sourceText?.includes(input.evidence)) throw badRequest("Quote the current user's own words.");
    const space = input.note?.space;
    if (space && (this.pinkySource ?? this).listRepos().filter(repo => repo.name === space).length !== 1)
      throw badRequest("Check the Space name with search_context.");
    if (!this.savePinkyMemory) throw new ApplicationError("service_unavailable", "Pinky memory is unavailable.");
    return { result: this.savePinkyMemory(input, JSON.stringify([id, runId, input.callId]), request.sourceTs) };
  }

  rememberPinkyLanguage(id: string, runId: string, input: import("@palmagent/shared").PinkyRememberLanguage) {
    const { request } = this.activePinkyToolRequest(id, runId, input.requestKey);
    if (!request.sourceText?.includes(input.evidence))
      throw badRequest("Quote the language preference from the current user's own words.");
    const language = input.language === null ? null : Intl.getCanonicalLocales(input.language)[0]!;
    if (!this.pinkyPreferences) throw new ApplicationError("service_unavailable", "Pinky memory is unavailable.");
    if (!this.pinkyPreferences.rememberReplyLanguage(language, request.sourceTs, id, input.requestKey))
      throw conflict("A newer language preference has already been saved.");
    return { language };
  }

  schedulePinkyFromAgent(id: string, runId: string, input: import("@palmagent/shared").PinkySchedule) {
    const { task, request } = this.activePinkyToolRequest(id, runId, input.requestKey);
    const source = this.pinkyReply(id, input.requestKey);
    if (source?.role !== "user") throw badRequest("The reminder needs a user message in this room.");
    const at = Date.parse(input.when);
    const timeZone = input.timeZone ?? request.timeZone;
    if (!timeZone) throw badRequest("Ask which time zone to use for this reminder.");
    const when = new Intl.DateTimeFormat(this.pinkyLanguage() ?? "en", { dateStyle: "full", timeStyle: "long", timeZone }).format(at);
    const receipt = { scheduledAt: new Date(at).toISOString(), timeZone, when, topic: input.topic };
    if (request.at !== null) {
      if (request.at === at && input.topic === request.topic) return receipt;
      throw conflict("This request already scheduled a different reminder.");
    }
    if (at <= Date.now()) throw badRequest("Choose a future reminder time.");
    const local = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
      minute: "2-digit", timeZone, hourCycle: "h23" }).format(at).replace(" ", "T");
    if (local !== input.when.slice(0, 16)) throw badRequest(`The supplied time and UTC offset do not match ${timeZone} on that date.`);
    const save = () => {
      this.db.setPinkyReminder(id, at, request.endpoint ?? undefined, source, input.topic);
      this.db.recordPinkySchedule(id, runId, input.requestKey, at, input.topic);
    };
    if (this.retainedTurns) this.retainedTurns.transaction(save);
    else this.db.transaction(save);
    Object.assign(task, this.db.pinkyReminderState(id));
    this.remindersChanged?.();
    this.broadcastTask(id);
    return receipt;
  }

  schedulePinkyReminder(id: string, input: import("@palmagent/shared").PinkyReminderCommandRequest): TaskState {
    this.assertTaskAdmission();
    const task = this.getTask(id);
    if (task.origin !== "pinky") throw badRequest("Choose a Pinky conversation.");
    const sourceId = "pinky-remind:" + input.clientMessageId;
    const receipt = "reminder:scheduled:" + input.clientMessageId;
    let sourceKey = this.db.pinkyUserMessageKey(id, sourceId);
    const requestMarker = sourceId + ":" + this.ids.digest(JSON.stringify([input.text, input.topic, input.at, input.locale, input.timeZone, input.replyToKey]));
    if (sourceKey !== undefined && !this.db.hasSessionImport(id, requestMarker)) throw conflict("This reminder request ID is already in use.");
    if (this.db.hasSessionImport(id, "pinky-note:" + receipt)) return task;
    if (isClosedTaskStatus(task.status)) throw conflict("Choose an open Pinky conversation.");
    const now = Date.now();
    const delivered = sourceKey !== undefined && this.db.hasSessionImport(id, `pinky-note:reminder:${sourceKey}:${input.at}`);
    if (input.at <= now && !delivered) throw badRequest("Choose a future reminder time.");
    const language = this.pinkyLanguage() ?? input.locale;
    const when = new Intl.DateTimeFormat(language, { year: "numeric", month: "short", day: "numeric", hour: "numeric",
      minute: "2-digit", timeZone: input.timeZone, timeZoneName: "short" }).format(input.at);
    if (sourceKey === undefined) {
      const replyTo = input.replyToKey === undefined ? undefined : this.pinkyReply(id, input.replyToKey);
      if (input.replyToKey !== undefined && !replyTo) throw badRequest("Choose a message in this Pinky conversation.");
      const subtype = task.prompt === input.text && !this.db.eventCursor(id) ? "dispatch" : "followup";
      const rows = this.db.importSessionEvents(task, [{ kind: "status", taskId: id, agent: task.agent, ts: now,
        payload: { subtype, messageId: sourceId, text: input.text, authoredText: true, replyTo } }], [requestMarker]);
      sourceKey = rows[0]?.seq;
      this.publishReplyEvents(task, rows);
    }
    if (!sourceKey) throw conflict("The reminder message is unavailable. Try again.");
    if (!delivered) this.setPinkyReminder(id, input.at, input.endpoint, sourceKey, input.topic);
    const confirmation = pinkyText[language].confirmReminder(when);
    this.postPinkyMessage(task, receipt, confirmation, now, input.replyToKey === undefined ? undefined : this.pinkyReply(id, sourceKey));
    return task;
  }

  switchPinkyAccount(id: string, input: import("@palmagent/shared").PinkyAccountRequest): TaskState {
    this.assertTaskAdmission();
    const task = this.getTask(id);
    if (task.origin !== "pinky") throw badRequest("Choose a Pinky conversation.");
    const current = task.sessionControl;
    const currentId = current?.accountId ?? "local-" + task.agent;
    if (input.agent === task.agent && input.accountId === currentId) return task;
    if (input.previousAccountId !== currentId) throw conflict("The account changed. Reopen the picker.");
    const unavailable = pinkySwitchUnavailable(task);
    if (unavailable) throw conflict(unavailable);
    if (this.supervisor.has(id)) throw conflict("Finish or stop the current turn to switch.");
    const side = this.sideChats?.get(id);
    if (side && side.status !== "ended") throw conflict("Close the side chat before switching.");
    const account = taskAccount(this.listAccounts(), input.agent, undefined, input.accountId);
    if (!account) throw badRequest("Choose an available account.");
    const changedAgent = task.agent !== input.agent;
    const next: TaskState = { ...task, agent: input.agent, sessionId: undefined, contextUsage: undefined,
      model: changedAgent ? defaultModel(input.agent, this.defaults) : task.model,
      effort: changedAgent ? defaultEffort(input.agent, this.defaults) : task.effort,
      permission: changedAgent ? defaultPermission(input.agent) : task.permission,
      updatedAt: Date.now(),
      sessionControl: { owner: "palmagent", accountId: account.id, accountName: account.name,
        home: this.accountProfiles?.directory(account.id) ?? this.nativeSession.home(input.agent),
        authoredPrompt: current?.authoredPrompt, transcript: "", cursor: 0, prefixHash: this.nativeSession.emptyTranscriptHash,
        pinkySwitch: { initialAgent: current?.pinkySwitch?.initialAgent ?? task.agent,
          initialAccountId: current?.pinkySwitch?.initialAccountId ?? currentId, through: this.db.eventCursor(id) } },
    };
    this.db.savePinkyBinding(next, currentId);
    Object.assign(task, next);
    this.broadcastTask(id);
    return task;
  }

  setPinkyReminder(id: string, at: number | null, endpoint?: string, replyToKey?: number, text?: string): TaskState {
    const task = this.getTask(id);
    if (task.origin !== "pinky" || isClosedTaskStatus(task.status)) throw conflict("Choose an open Pinky thread.");
    if (at !== null && at <= Date.now()) throw badRequest("Choose a future reminder time.");
    const replyTo = replyToKey === undefined ? undefined :
      task.pinkyReminders?.find(reminder => reminder.replyTo?.key === replyToKey)?.replyTo ?? this.pinkyReply(id, replyToKey);
    if (replyToKey !== undefined && !replyTo) throw badRequest("Choose a message in this Pinky conversation.");
    this.db.setPinkyReminder(id, at, endpoint, replyTo, text);
    Object.assign(task, this.db.pinkyReminderState(id));
    this.remindersChanged?.();
    this.broadcastTask(id);
    return task;
  }

  private postPinkyMessage(task: TaskState, key: string, text: string, now: number, replyTo?: PinkyReplyTarget): number | false {
    const messageId = "pinky-note:" + key;
    if (this.db.hasSessionImport(task.taskId, messageId)) return false;
    const rows = this.db.importSessionEvents(task, [{ kind: "assistant_text", agent: task.agent, taskId: task.taskId,
      ts: now, payload: { text, phase: "final", messageId, ...(replyTo && { replyTo }) } }], [messageId]);
    if (!rows.length) return false;
    task.lastActivityAt = now;
    this.publishReplyEvents(task, rows);
    this.broadcastTask(task.taskId);
    return rows[0].seq;
  }

  pinkyReviewAt(): number | undefined {
    const home = this.pinkyHome();
    if (!home || home.status !== "idle" || this.hasPinkyWork?.(home.taskId)) return;
    const [last] = this.db.recentPinkyNotes(home.taskId, "cooldown");
    return Math.max(home.lastActivityAt + 300_000, last ? last.ts + 3_600_000 : 0);
  }

  pinkyResearchProfile(brain: "codex" | "claude" | "chat", now: number) {
    const at = this.pinkyReviewAt();
    if (at === undefined || at > now || this.updating) return;
    const home = this.pinkyHome()!;
    const provider = brain === "chat" ? home.agent : brain;
    if (provider === "antigravity") return;
    return { room: home.taskId, cursor: this.db.eventCursor(home.taskId), provider, language: this.pinkyPreferences?.rememberedReplyLanguage() ?? this.pinkyLanguage() ?? "en",
      home: brain === "chat" && home.sessionControl?.home ? home.sessionControl.home : this.nativeSession.home(provider),
      model: brain === "chat" ? home.model : undefined };
  }

  pinkyReviewContext(room: string) {
    return {
      projects: reviewProjects(this.pinkySource?.pinkyProjects() ?? [], this.db.pinkySuggestionReceipts(room)),
      history: recentPinkyChat(this.db.conversationPage(room).transcript, false, job => this.pinkyResult?.(room, job)) ?? [],
    };
  }

  pinkyPreviousSuggestions(room: string, projects: ReviewProject[]) {
    return previousSuggestions(projects, this.db.recentPinkyNotes(room, "suggestions"));
  }

  deliverPinkyInsight(room: string, digest: string, selected: ReviewProject[], message: string, now: number) {
    const home = this.pinkyHome();
    if (home?.taskId !== room) return;
    const note = projectNote(selected, digest, message, this.pinkyLanguage() ?? "en");
    if (this.postPinkyMessage(home, note.key, note.text, now))
      this.notifyPinkyOutcome(room, note.key, message);
  }

  remindersChanged?: () => void;
  nextPinkyReminder() { return this.db.nextPinkyReminder(); }

  deliverPinkyReminders(now: number): void {
    for (const { id, endpoint, at, replyTo, text } of this.db.duePinkyReminders(now)) {
      const task = this.cache.get(id);
      const open = task && !isClosedTaskStatus(task.status);
      const copy = pinkyText[this.pinkyLanguage() ?? "en"];
      if (open) {
        const key = replyTo ? `reminder:${replyTo.key}:${at}` : `reminder:${at}`;
        this.postPinkyMessage(task, key, text ?? (replyTo ? copy.messageReminder : copy.chatReminder), now, replyTo);
      }
      if (!this.db.acknowledgePinkyReminder(id, at, replyTo?.key) || !task) continue;
      Object.assign(task, this.db.pinkyReminderState(id));
      this.broadcastTask(id);
      if (open && endpoint) this.push?.notify({ title: copy.reminderTitle, body: (text ?? replyTo?.text ?? headline(task)).slice(0, 160),
        taskId: id, url: `/#/pinky/${encodeURIComponent(id)}` }, endpoint);
    }
  }

  pin(id: string, pinned: boolean): TaskState {
    const task = this.getTask(id);
    if (this.retainedTurns) {
      const result = this.retainedTurns.editTask(id, { action: "pin", pinned });
      if (result.updatedAt !== undefined) {
        Object.assign(task, { pinnedAt: result.pinnedAt ?? undefined, updatedAt: result.updatedAt });
        this.broadcastTask(id);
      }
      return task;
    }
    if (pinned && task.status === "archived") throw conflict("Archived tasks cannot be pinned");
    if ((task.pinnedAt !== undefined) === pinned) return task;
    const now = Date.now();
    task.pinnedAt = this.metadata.setTaskPin(id, pinned, now);
    task.updatedAt = now;
    this.broadcastTask(task.taskId);
    return task;
  }

  movePin(id: string, targetId: string, placement: "before" | "after"): TaskState[] {
    const task = this.getTask(id);
    const target = this.getTask(targetId);
    if (this.retainedTurns) {
      const result = this.retainedTurns.editTask(id, { action: "order", targetId, placement });
      const changed = result.changes!.map(patch => Object.assign(this.getTask(patch.taskId), patch));
      if (changed.length) this.hub.emitTaskChanges(changed, []);
      return result.order!.map(key => this.getTask(key));
    }
    if ([task, target].some(t => t.status === "archived" || t.pinnedAt === undefined)) {
      throw conflict("Both chats must still be pinned. Refresh and try again.");
    }
    const pins = [...this.cache.values()].filter(t => t.status !== "archived" && t.pinnedAt !== undefined)
      .sort((a, b) => a.pinnedAt! - b.pinnedAt! || a.taskId.localeCompare(b.taskId));
    if (id === targetId) return pins;
    const slots = pins.map(t => t.pinnedAt!);
    const ordered = pins.filter(t => t.taskId !== id);
    ordered.splice(ordered.findIndex(t => t.taskId === targetId) + (placement === "after" ? 1 : 0), 0, task);
    const changed = ordered.flatMap((t, i) => t.pinnedAt === slots[i] ? [] : [{ taskId: t.taskId, pinnedAt: slots[i] }]);
    if (!changed.length) return ordered;
    // Reuse existing slots atomically. New pins still append, and activity is untouched.
    const now = Math.max(Date.now(), ...pins.map(t => t.updatedAt + 1));
    this.metadata.setTaskPinOrder(changed, now);
    const reordered = changed.map(pin => Object.assign(this.getTask(pin.taskId), { pinnedAt: pin.pinnedAt, updatedAt: now }));
    this.hub.emitTaskChanges(reordered, []);
    return ordered;
  }

  private observeProviderTitle(task: TaskState, value: string | null, prompt?: string) {
    const title = value?.trim() || undefined;
    const firstPrompt = !task.prompt && task.sessionControl?.transcript && !task.sessionControl.authoredPrompt ? prompt?.trim() || undefined : undefined;
    if (task.providerTitle === title && !firstPrompt) return;
    this.metadata.setProviderTitle(task.taskId, title, firstPrompt);
    task.providerTitle = title;
    if (firstPrompt) task.prompt = firstPrompt;
    this.broadcastTask(task.taskId);
  }

  private async refreshProviderTitles(tasks: TaskState[]) {
    const ticket = Symbol();
    const groups = new Map<string, { agent: AgentKind; home: string; tasks: TaskState[] }>();
    for (const task of tasks) {
      if (task.agent === "antigravity" || usesTemporaryCodexThread(task) || !task.sessionId || !task.worktreePath || task.title) continue;
      const home = task.sessionControl?.home ?? this.nativeSession.home(task.agent);
      const key = JSON.stringify([task.agent, home]);
      const group = groups.get(key) ?? { agent: task.agent, home, tasks: [] };
      group.tasks.push(task);
      groups.set(key, group);
      this.pendingTitleReads.set(task.taskId, ticket);
    }
    for (const { agent, home, tasks: group } of groups.values()) {
      for (let i = 0; i < group.length && !this.shuttingDown; i += 32) {
        const batch = group.slice(i, i + 32);
        const targets = batch.map(task => ({ sessionId: task.sessionId!, cwd: task.worktreePath! }));
        const labels = await this.nativeSession.readTitles(agent, home, targets, this.titleReads.signal).catch(() => undefined);
        for (const [j, task] of batch.entries()) {
          if (this.pendingTitleReads.get(task.taskId) !== ticket) continue;
          this.pendingTitleReads.delete(task.taskId);
          const label = labels?.get(targets[j].sessionId);
          if (label && !this.shuttingDown && this.db.isOpen && this.cache.get(task.taskId) === task && task.sessionId === targets[j].sessionId) {
            this.observeProviderTitle(task, label.title, label.firstPrompt);
          }
        }
      }
    }
  }

  rename(id: string, title: string): TaskState {
    const task = this.getTask(id);
    if (this.retainedTurns) {
      const result = this.retainedTurns.editTask(id, { action: "rename", title });
      if (result.updatedAt !== undefined) { Object.assign(task, result); this.broadcastTask(id); }
      return task;
    }
    if (task.title === title) return task;
    const now = Date.now();
    // Display metadata only: no agent event, activity bump, or ownership handoff.
    this.metadata.setTaskTitle(id, title, now);
    task.title = title;
    task.updatedAt = now;
    this.broadcastTask(task.taskId);
    return task;
  }

  handoff(id: string): SessionHandoffResponse {
    const task = this.getTask(id);
    if (this.needsHandoff(task)) {
      const control = this.handoffCheckpoint(task);
      this.pauseForShell(task, control);
      this.broadcastTask(task.taskId);
    }
    return { task, command: this.nativeSession.resumeCommand(task) };
  }

  private needsHandoff(task: TaskState): boolean {
    if (task.origin === "pinky") throw conflict("Continue this conversation in Pinky.");
    if (task.agent === "antigravity") throw conflict("Shell handoff is unavailable for Antigravity tasks.");
    if (this.retainedTurns) {
      if (this.nativeAction(task, "handoff") === "resumeCommand") return false;
    } else {
      if (task.sessionControl?.owner === "shared") return false;
      if (task.sessionControl?.owner === "local") return false;
      this.assertSessionOwnership(task);
      if (this.supervisor.has(task.taskId) || !["idle", "failed"].includes(task.status)) throw conflict("Stop the active turn and wait for it to finish before handing off");
      if (!task.sessionId) throw conflict("This task has no native session yet");
    }
    return true;
  }

  private handoffCheckpoint(task: TaskState, afterMessageId?: string) {
    try { return this.nativeSession.checkpoint(task, afterMessageId); }
    catch (error) { throw conflict(error instanceof Error ? error.message : "Native session is unavailable"); }
  }

  private pauseForShell(task: TaskState, control: NonNullable<TaskState["sessionControl"]>) {
    const id = task.taskId;
    if (this.retainedTurns) this.retainedTurns.transaction(() => {
      this.retainedTurns!.queue(id, {kind: "pause"});
      this.metadata.setSessionControl(id, control);
    });
    else { this.messages.pause(id); this.metadata.setSessionControl(id, control); }
    task.sessionControl = control;
  }

  private claimImage(task: TaskState, sessionId: string, receipt: string) {
    if (task.worktreePath) this.attachments.acceptDelivery(task.taskId, { agent: task.agent, sessionId,
      cwd: task.worktreePath, home: task.sessionControl?.home ?? this.providerHome(task.agent) }, receipt);
  }

  private captureCommittedReply(task: TaskState, revision: number, recovering = false) {
    const pending = this.captureOutputs(task, revision, revision, recovering);
    // File snapshots and delivered images are already keyed by reply identity.
    // If the owner closes before acknowledgement, the next owner can retry.
    const finish = () => {
      if (!this.shuttingDown) this.retainedTurns!.captured(task.taskId, revision);
    };
    if (!pending.length) finish();
    else void Promise.allSettled(pending).then(finish).catch(() => {});
  }

  private captureLinkedImage(task: TaskState, key: number, path: string) {
    const snapshot = JSON.stringify([key, path]);
    if (receiptFromImagePath(path) || this.attachments.deliveredImageId(task.taskId, snapshot)) return;
    return this.captureReplyImage(task, key, path, snapshot);
  }

  private captureOutputs(task: TaskState, from: number, through: number, recovering = false) {
    const pending: Promise<unknown>[] = [];
    for (const { key, id, text, images, files } of this.db.revisedReplyOutputs(task.taskId, from, through)) {
      if (recovering && task.sessionId) {
        const receipts = new ImageDeliveryReceipts().from({ agent: task.agent, taskId: task.taskId, kind: "assistant_text", ts: task.lastActivityAt,
          payload: { text, messageId: id } });
        for (const receipt of receipts) {
          try { this.claimImage(task, task.sessionId, receipt); } catch { /* Opening the link can retry. */ }
        }
      }
      if (!this.taskPreviews) continue;
      for (const path of images) {
        try {
          const image = this.captureLinkedImage(task, key, path);
          if (image) pending.push(image);
        } catch { /* The original reply remains available. */ }
      }
      for (const path of files) {
        try { this.captureFile(task, key, path, id); }
        catch { /* Opening the link retries capture. */ }
      }
    }
    return pending;
  }

  private publishReplyEvents(task: TaskState, rows: EventRow[]): void {
    if (!rows.length) return;
    if (this.taskPreviews) {
      for (const { seq, event } of rows) {
        if (event.kind === "output_image" && event.payload.source === "message" && "path" in event.payload) {
          try { void this.captureLinkedImage(task, seq, event.payload.path)?.catch(() => {}); }
          catch { /* The original reply remains available. */ }
        }
      }
      const changedReply = rows.some(({ event }) => event.kind === "assistant_text" || event.kind === "result"
        || event.kind === "status" && (event.payload as { subtype?: string } | null)?.subtype === "assistant_message");
      if (changedReply) void Promise.allSettled(this.captureOutputs(task, rows[0].seq, rows.at(-1)!.seq));
    }
    for (const row of rows) this.hub.emitEvent(row);
  }

  private acceptDeliveredImages(task: TaskState, events: AgentEvent[]): void {
    for (const event of events) {
      if (event.kind === "output_image" && event.payload.source === "message" && "data" in event.payload) {
        // Keep large assistant images visible without loading a deferred transcript record.
        try {
          const attachmentId = this.attachments.savePreview(task.taskId, undefined, decodeBase64(event.payload.data));
          event.payload = { source: "message", attachmentId };
        } catch { /* Keep the bounded inline event if attachment storage is unavailable. */ }
      }
      const sessionId = event.sessionId ?? task.sessionId;
      if (!sessionId) continue;
      for (const receipt of this.deliveryReceipts.from(event)) {
        try { this.claimImage(task, sessionId, receipt); }
        catch {
          // Keep the receipt available for a reader to retry. A full attachment
          // store must not discard the agent's reply or stop provider replay.
          if (event.kind === "tool_result" && event.payload && typeof event.payload === "object") {
            event.payload = { ...event.payload, imageDeliveryError: "Image storage unavailable. Open the delivered link to retry." };
          }
        }
      }
    }
  }

  // This entry point is exposed only on the owner-only local control socket.
  async dispatchSession(req: DispatchSessionRequest): Promise<TaskState> {
    this.assertTaskAdmission();
    if (!req || !["claude", "codex"].includes(req.agent) || typeof req.cwd !== "string" || typeof req.home !== "string") throw badRequest("agent, sessionId, cwd and provider home are required");
    let task = this.listTasks().find((t) => t.agent === req.agent && t.sessionId === req.sessionId);
    const { cwd, home, transcript, identity } = this.nativeSession.resolveDispatch(
      req, task?.sessionControl?.home ?? this.nativeSession.home(req.agent),
    );
    let checkpoint: TaskState["sessionControl"];
    if (task) {
      if (this.nativeSession.realpath(task.worktreePath!) !== cwd) throw conflict("The working directory differs from the existing Task. History was not synchronized.");
      if (!task.sessionControl || task.sessionControl.owner === "palmagent") {
        if (!this.needsHandoff(task)) throw conflict("The session owner changed. Retry dispatch.");
        // A standalone transcript reply need not contain a provider message ID.
        // Reuse its verified byte boundary only until a managed turn intervenes.
        if (task.sessionControl?.transcript === transcript && task.sessionControl.importedRanges?.length &&
            this.db.lastMessageImported(task.taskId, req.sessionId)) {
          checkpoint = { ...task.sessionControl, sharedHistory: "transcript" };
        } else {
          if (task.agent !== "codex") throw conflict("This session is already controlled by Palmagent. History was not synchronized.");
          const messageId = this.db.lastAssistantMessageId(task.taskId);
          if (!messageId) throw conflict("Cannot identify the last Palmagent reply. Codex history was not synchronized.");
          checkpoint = this.handoffCheckpoint(task, messageId);
        }
      }
      if (task.sessionControl?.owner === "returning" && (task.sessionControl.waitPid !== req.waitPid || task.sessionControl.waitIdentity !== identity)) throw conflict("A different local writer is already returning this session");
    } else {
      const now = Date.now();
      const repo = await this.createRepo({ path: cwd });
      // Recheck ownership after remote discovery yielded to another import.
      if (this.listTasks().some(t => t.agent === req.agent && t.sessionId === req.sessionId)) return this.dispatchSession(req);
      this.assertTaskAdmission();
      task = { taskId: this.ids.next("t"), repoId: repo.id, agent: req.agent, prompt: "", status: "idle", interrupted: false,
        sessionId: req.sessionId, worktreePath: cwd, permission: DEFAULT_PERMISSION[req.agent], createdAt: now, updatedAt: now, lastActivityAt: now,
        sessionControl: { owner: "local", home, transcript, cursor: 0, prefixHash: this.nativeSession.emptyTranscriptHash } };
      this.insertTask(task);
      this.cache.set(task.taskId, task);
      this.hub.emitReadChange({ type: "read-change", usage: true });
    }
    const recheck: "full" | "recent" = req.fullSync ? "full" : "recent";
    const refreshing = this.sharedRefreshing.get(task.taskId);
    if (refreshing) {
      await refreshing;
      // Revalidate ownership and writer identity after the background poll.
      return this.dispatchSession(req);
    }
    this.sharedRetryAt.delete(task.taskId);
    if (task.sessionControl?.owner === "shared") {
      if (!this.sharedSessions || isClosedTaskStatus(task.status)) throw conflict("Shared session is unavailable. History was not synchronized.");
      task.sessionControl = { ...task.sessionControl, recheck };
      await this.refreshShared(task);
      if (task.sessionControl.recheck || task.sessionControl.error)
        throw conflict(task.sessionControl.error ?? "Shared history was not synchronized.");
      return task;
    }
    const control = { ...(checkpoint ?? task.sessionControl!), recheck, owner: "returning" as const, waitPid: req.waitPid, waitIdentity: identity, error: undefined };
    if (checkpoint) this.pauseForShell(task, control);
    else {
      this.metadata.setSessionControl(task.taskId, control);
      task.sessionControl = control;
    }
    if (this.sharedSessions && req.agent === "codex") await this.refreshShared(task);
    if (task.sessionControl?.owner === "returning") {
      const connectionError = task.sessionControl.error;
      this.syncReturning(task);
      if (!task.sessionControl?.error && connectionError && task.sessionControl?.owner === "returning") {
        task.sessionControl = { ...task.sessionControl, error: connectionError };
        this.metadata.setSessionControl(task.taskId, task.sessionControl);
      }
      if (task.sessionControl?.recheck && task.sessionControl.error) throw conflict(task.sessionControl.error);
    }
    if (!this.sharedConnected(task)) void this.refreshProviderTitles([task]);
    this.broadcastTask(task.taskId);
    return task;
  }

  private sharedConnected(task: TaskState): boolean {
    return task.sessionControl?.owner === "shared" && task.sessionControl.connection === "connected" && this.sharedConnections.has(task.taskId);
  }

  private async approveShared(task: TaskState, decision: string): Promise<TaskState> {
    const pending = task.pendingApproval;
    if (!pending || !await this.sharedConnections.get(task.taskId)?.approve(pending.requestId, decision)) throw conflict("Approval delivery could not be confirmed. The request has been kept.");
    this.commitTask(task, {}, () => this.metadata.insertApproval(task.taskId, null, JSON.stringify(pending), decision, Date.now()),
      { subtype: "approval", decision, request: pending });
    await this.refreshShared(task);
    return task;
  }

  private async stopShared(task: TaskState, cancel: boolean): Promise<TaskState> {
    this.messages.pause(task.taskId);
    if (!cancel && ["idle", "failed"].includes(task.status)) return task;
    if (!["idle", "failed", "cancelled", "archived"].includes(task.status) && !await this.sharedConnections.get(task.taskId)?.interrupt()) throw conflict("The shared turn could not confirm the interrupt. Its process has been left running.");
    if (cancel) {
      this.transition(task, "cancelled");
      this.sharedConnections.get(task.taskId)?.close(); this.sharedConnections.delete(task.taskId);
    } else { task.interrupted = true; await this.refreshShared(task); }
    return task;
  }

  private async sendShared(task: TaskState, text: string, images: InputAttachment[] | undefined, messageId: string, selections?: SkillSelection[], settings?: Pick<MessageSettings, "model" | "effort">) {
    const id = task.taskId, connection = this.sharedConnections.get(id);
    if (!connection || !this.sharedConnected(task)) return "rejected" as const;
    this.sharedSending.add(id);
    let submitted = false;
    try {
      const skills = await this.resolveSkills({ taskId: id }, selections);
      submitted = true;
      const prompt = agentMessageText(text, images, skills);
      return await connection.send(prompt, images, messageId, skills, settings);
    } catch { return submitted ? "unknown" as const : "rejected" as const; }
    finally { this.sharedSending.delete(id); if (!this.shuttingDown) void this.refreshShared(task); }
  }

  private async refreshShared(task: TaskState): Promise<void> {
    const id = task.taskId;
    if (this.shuttingDown || !this.sharedSessions || this.sharedRefreshing.has(id) || isClosedTaskStatus(task.status)
      || (this.sharedRetryAt.get(id) ?? 0) > Date.now()) return;
    let release!: () => void;
    this.sharedRefreshing.set(id, new Promise<void>(resolve => { release = resolve; }));
    let connection = this.sharedConnections.get(id);
    try {
      const socket = task.sessionControl!.sharedSocket ?? this.nativeSession.sharedSocket(task);
      if (!socket) { this.sharedRetryAt.set(id, Date.now() + 5000); return; }
      if (!connection) {
        connection = await this.sharedSessions.connect({ taskId: id, agent: task.agent, sessionId: task.sessionId!, cwd: task.worktreePath!, home: task.sessionControl!.home, socket, afterTurnId: task.sessionControl!.afterTurnId },
          () => { if (!this.shuttingDown) void this.refreshShared(task); });
        if (!connection) return;
      }
      if (this.shuttingDown || isClosedTaskStatus(task.status)) { connection.close(); return; }
      const snapshot = await connection.snapshot();
      if (snapshot.turnId && snapshot.turnId !== this.sharedTurns.get(id)) {
        this.sharedTurns.set(id, snapshot.turnId); this.sharedTerminal.delete(id);
      }
      // Existing legacy previews keep their transcript cursor. New shared
      // imports use stable provider event identities across reconnects.
      const source = task.sessionControl!.sharedHistory ?? (task.sessionControl!.cursor > 0 ? "transcript" : "provider");
      const { recheck, throughTurnId } = task.sessionControl!;
      const history = await connection.history(recheck, throughTurnId);
      if (this.shuttingDown || isClosedTaskStatus(task.status)) { connection.close(); return; }
      const control = { ...task.sessionControl!, owner: "shared" as const, connection: "connected" as const, sharedHistory: source, sharedSocket: socket, error: undefined };
      for (const { event } of history) {
        const stopped = event.payload as { code?: string; turnId?: string; message?: string } | null;
        if (event.kind === "error" && stopped?.code === AGENT_HOOK_STOPPED && typeof stopped.turnId === "string" && typeof stopped.message === "string") {
          control.stoppedHook = { turnId: stopped.turnId, message: stopped.message };
        }
      }
      delete control.waitPid; delete control.waitIdentity;
      const latest = history.filter(row => row.event.kind === "result").at(-1)?.event.payload as { turnId?: string } | undefined;
      if (latest?.turnId) control.throughTurnId = latest.turnId;
      const update: TaskState = { ...task, sessionControl: control };
      const imported = source === "transcript" ? this.nativeSession.synchronize(update, { preview: true }) : undefined;
      if (imported) update.sessionControl = { ...control, ...imported.control };
      delete update.sessionControl!.recheck;
      const providerEvents = history.flatMap(({ key, event }) => {
        const output = event.kind === "tool_result" || event.kind === "tool_call" || event.kind === "status"
          ? extractOutputImages(event.payload) : { payload: event.payload, images: [] };
        const normalized = { ...event, payload: output.payload, agent: task.agent, ts: Date.now() } as AgentEvent;
        const result = event.payload as { turnId?: string; subtype?: string; is_error?: boolean } | null;
        if (event.kind === "result" && !result?.is_error && result?.turnId && result.turnId === control.stoppedHook?.turnId) {
          normalized.payload = { ...result, is_error: true, subtype: "hook_stopped", providerStatus: result.subtype,
            error: { message: control.stoppedHook.message } };
        }
        return [{ key, event: normalized }, ...output.images.map((image, index) => ({ key: `${key}/image/${index}`, event: { ...normalized, kind: "output_image" as const, payload: toolImagePayload(image, event) } }))];
      });
      const events = imported?.events ?? providerEvents.map(({ event }) => event);
      for (const event of events) {
        if (event.kind !== "status") continue;
        const payload = event.payload as { subtype?: string; messageId?: string; text?: string; authoredText?: true; skills?: SkillSelection[]; attachments?: unknown; images?: number; imageOnly?: true };
        if (!payload?.messageId || !["followup", "steer", "dispatch"].includes(payload.subtype ?? "")) continue;
        const message = this.messages.state(id).messages.find(entry => entry.id === payload.messageId);
        if (message?.authoredText) Object.assign(payload, { text: message.text, authoredText: true, skills: message.skills, replyTo: message.replyTo });
        if (message?.attachments?.length) Object.assign(payload, { attachments: message.attachments, images: message.attachments.length, imageOnly: message.imageOnly });
      }
      if (snapshot.title !== undefined) {
        this.pendingTitleReads.delete(id);
        this.observeProviderTitle(task, snapshot.title, snapshot.firstPrompt);
      }
      const nextStatus = snapshot.question ? "awaiting_input" : snapshot.approval ? "awaiting_approval" : snapshot.status;
      if (!recheck && !events.length && !history.length && (!imported || imported.control.cursor === task.sessionControl?.cursor) && task.sessionControl?.owner === "shared" && task.sessionControl.connection === "connected" && !task.sessionControl.error
        && task.status === nextStatus && task.model === snapshot.model && task.effort === snapshot.effort && task.permission === "managed"
        && JSON.stringify(task.pendingInput) === JSON.stringify(snapshot.question) && JSON.stringify(task.pendingApproval) === JSON.stringify(snapshot.approval)) return;
      const results = imported ? providerEvents.filter(({ event }) => event.kind === "result" ||
        event.kind === "error" && (event.payload as { code?: string } | null)?.code === AGENT_HOOK_STOPPED) : [];
      this.acceptDeliveredImages(task, events);
      const rows = this.db.importSessionEvents(update, events, imported ? imported.ids : providerEvents.map(event => event.key),
        results.length ? { events: results.map(({ event }) => event), ids: results.map(({ key }) => key) } : undefined);
      if (recheck || rows.length) console.info(JSON.stringify({ event: "session_sync", taskId: id, source,
        mode: recheck ?? "stream", scanned: events.length + results.length, inserted: rows.length, overlap: imported?.overlap }));
      task.sessionControl = update.sessionControl;
      this.sharedConnections.set(id, connection);
      this.sharedRetryAt.delete(id);
      for (const { event } of history) {
        if (event.kind === "status") {
          const payload = event.payload as { messageId?: string };
          if (payload.messageId) this.messages.delivered(id, payload.messageId);
        }
      }
      this.publishReplyEvents(task, rows);
      if (rows.length) { task.lastActivityAt = Date.now(); this.refreshPrs(task); this.refreshContextUsage(task); }
      const result = providerEvents.filter(({ event }) => event.kind === "result").at(-1)?.event.payload as { turnId?: string; is_error?: boolean } | undefined;
      if (result && (!result.turnId || !this.sharedTurns.has(id) || result.turnId === this.sharedTurns.get(id))) this.sharedTerminal.set(id, !result.is_error);
      this.applySharedSnapshot(task, snapshot, this.sharedTerminal.get(id));
      this.broadcastTask(task.taskId);
    } catch (error) {
      console.error(JSON.stringify({ event: "shared_sync_failed", taskId: id, mode: task.sessionControl?.recheck ?? "stream",
        reason: error instanceof Error && /cursor|boundary|history/.test(error.message) ? "history" : "connection_or_import" }));
      connection?.close(); this.sharedConnections.delete(id);
      this.sharedRetryAt.set(id, Date.now() + 5000);
      if (!this.shuttingDown && !isClosedTaskStatus(task.status) && task.sessionControl) {
        task.sessionControl = { ...task.sessionControl, ...(task.sessionControl.owner === "shared" ? { connection: "reconnecting" as const } : {}),
          error: error instanceof Error ? error.message : "The shared session connection failed." };
        this.metadata.setSessionControl(id, task.sessionControl);
        this.broadcastTask(task.taskId);
      }
    } finally { this.sharedRefreshing.delete(id); release(); }
  }

  private applySharedSnapshot(task: TaskState, snapshot: SharedSessionSnapshot, completed: boolean | undefined) {
    const id = task.taskId, now = Date.now();
    const native = this.retainedTurns;
    const plan = native ? native.sharedSnapshot(id, {
      running: snapshot.status === "running", sending: this.sharedSending.has(id), completed, now, runId: this.ids.uuid(),
      question: JSON.stringify(snapshot.question), approval: JSON.stringify(snapshot.approval), model: snapshot.model, effort: snapshot.effort,
    }) : this.localSharedSnapshot(task, snapshot, completed);
    if (!plan) return;
    const { status, interrupted, wasActive } = plan;
    const newQuestion = snapshot.question && snapshot.question.requestId !== task.pendingInput?.requestId;
    const newApproval = snapshot.approval && snapshot.approval.requestId !== task.pendingApproval?.requestId;
    if (!native) this.metadata.transaction(() => {
      this.metadata.setTaskPendingInput(id, snapshot.question, now);
      this.metadata.setTaskPendingApproval(id, snapshot.approval, now);
      this.metadata.setTaskStatus(id, status, interrupted, now);
      this.metadata.setTaskSettings(id, snapshot.model, snapshot.effort, "managed", now);
    });
    Object.assign(task, { status, interrupted, updatedAt: now, permission: "managed", pendingInput: snapshot.question, pendingApproval: snapshot.approval, model: snapshot.model, effort: snapshot.effort });
    if (!native && snapshot.status === "running" && !this.messages.state(id).runId) this.messages.beginRun(id);
    if (!native && snapshot.status === "idle" && (wasActive || this.messages.state(id).runId)) this.messages.finish(id, !completed, false);
    if (newQuestion) this.notifyPush(task, { kind: "input", question: snapshot.question! });
    if (newApproval) this.notifyPush(task, { kind: "approval" });
    if (snapshot.status === "idle" && (completed || !wasActive)) this.messages.pump(id);
    if (wasActive && snapshot.status === "idle" && completed && !this.messages.state(id).runId) this.notifyPush(task, { kind: "finished" });
    if (snapshot.status === "idle") { this.sharedTerminal.delete(id); this.sharedTurns.delete(id); }
  }

  private localSharedSnapshot(task: TaskState, snapshot: SharedSessionSnapshot, completed?: boolean) {
    if (snapshot.status === "idle" && this.sharedSending.has(task.taskId)) return;
    const wasActive = !["idle", "failed"].includes(task.status);
    // A status read can race the completion notification. Keep the run open
    // until its terminal result arrives; a following poll consumes it once.
    if (snapshot.status === "idle" && wasActive && completed === undefined) return;
    const status = snapshot.question ? "awaiting_input" : snapshot.approval ? "awaiting_approval" : snapshot.status;
    const interrupted = snapshot.status === "running" || completed ? false : completed === false || task.interrupted;
    return { status: status as TaskStatus, interrupted, wasActive };
  }

  reconcileLocalSessions(): void {
    for (const task of this.cache.values()) {
      const control = task.sessionControl;
      if (control?.owner === "shared") {
        if (!isClosedTaskStatus(task.status)) void this.refreshShared(task);
        continue;
      }
      if (control?.owner !== "returning") continue;
      // Existing previews upgrade in place as soon as their native server is
      // reachable. Dispatching an unrelated session never adds it to this cache.
      if (task.agent === "codex" && this.sharedSessions && !isClosedTaskStatus(task.status)) void this.refreshShared(task);
      if (this.sharedRefreshing.has(task.taskId)) continue;
      this.syncReturning(task);
    }
  }

  private syncReturning(task: TaskState) {
    const control = task.sessionControl!;
    try {
      if (!control.waitPid || !control.waitIdentity) throw new Error("Missing local writer identity");
      const preview = this.nativeSession.processIdentity(control.waitPid) === control.waitIdentity;
      const synced = this.nativeSession.synchronize(task, { preview });
      if (preview && synced.control.cursor === control.cursor && !control.error && !control.recheck) return;
      const updated = { ...task, sessionControl: synced.control };
      this.acceptDeliveredImages(task, synced.events);
      const recovered = synced.ids.slice(0, synced.overlap).filter(id => !this.db.hasSessionImport(task.taskId, id)).length;
      const rows = this.db.importSessionEvents(updated, synced.events, synced.ids);
      task.sessionControl = synced.control;
      console.info(JSON.stringify({ event: "session_sync", taskId: task.taskId, source: "transcript",
        mode: control.recheck ?? "incremental", from: control.cursor, to: synced.control.cursor,
        scanned: synced.ids.length, overlap: synced.overlap, inserted: rows.length,
        recovered }));
      if (rows.some(row => row.event.kind === "result")) this.hub.emitReadChange({ type: "read-change", usage: true });
      this.refreshPrs(task);
      this.refreshContextUsage(task);
      if (!task.prompt) {
        const first = synced.events.find(event => event.kind === "status" && (event.payload as { subtype?: string })?.subtype === "followup");
        const prompt = (first?.payload as { text?: string } | undefined)?.text;
        if (prompt) this.observeProviderTitle(task, task.providerTitle ?? null, prompt);
      }
      if (task.agent === "claude" && synced.control.cursor !== control.cursor) void this.refreshProviderTitles([task]);
      if (rows.length) task.lastActivityAt = Date.now();
      this.publishReplyEvents(task, rows);
      this.broadcastTask(task.taskId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Session synchronization failed";
      if (control.error === message && !control.recheck) return;
      console.error(JSON.stringify({ event: "session_sync_failed", taskId: task.taskId, cursor: control.cursor,
        reason: message.includes("cursor") ? "prefix" : message.includes("identity") ? "identity" :
          error instanceof SyntaxError ? "invalid_record" : "import" }));
      const failed = { ...task.sessionControl!, error: message };
      this.metadata.setSessionControl(task.taskId, failed);
      task.sessionControl = failed;
      this.broadcastTask(task.taskId);
    }
  }

  // ---- GitHub PR status (github.ts implements the fetch; we are its sink) ----
  // Tasks the refresher may still want to poll: at least one PR, and not retired
  // (archived/cancelled PRs are frozen). Returns the live PrRef arrays by reference
  // — github.ts only reads them, then hands patches back via applyPrStatuses.
  tasksWithPrs(): { taskId: string; prs: PrRef[] }[] {
    const out: { taskId: string; prs: PrRef[] }[] = [];
    for (const t of this.cache.values()) {
      if (t.prs?.length && t.status !== "archived" && t.status !== "cancelled") {
        out.push({ taskId: t.taskId, prs: t.prs });
      }
    }
    return out;
  }
  // Merge fetched status (keyed by PR url) onto a task's PRs; persist + broadcast
  // only when something actually changed. Unknown urls are ignored (the list may
  // have shifted between fetch and apply).
  applyPrStatuses(taskId: string, patches: Map<string, Partial<PrRef>>): void {
    const task = this.cache.get(taskId);
    if (!task?.prs?.length) return;
    if (this.retainedTurns) {
      const result = this.retainedTurns.editTask(taskId, { action: "pulls", patches: Object.fromEntries(patches) });
      if (result.prs) {
        Object.assign(task, result, { prUrl: result.prs[0]?.url });
        this.broadcastTask(taskId);
      }
      return;
    }
    let changed = false;
    const prs = task.prs.map((pr) => {
      const patch = patches.get(pr.url);
      if (!patch) return pr;
      const next = { ...pr, ...patch };
      // Ignore fetchedAt-only churn so an unchanged poll doesn't re-broadcast.
      if (next.status !== pr.status || next.checks !== pr.checks || next.title !== pr.title || next.branch !== pr.branch) {
        changed = true;
      }
      return next;
    });
    if (!changed) return;
    const now = Date.now();
    this.metadata.setTaskPrs(taskId, prs, now);
    Object.assign(task, { prs, prUrl: prs[0]?.url, updatedAt: now });
    this.broadcastTask(task.taskId);
  }

  // ---- usage ----
  // Composition selects the native read projection or the legacy local repository.
  usage(): AgentUsage[] | Promise<AgentUsage[]> {
    return this.usageReader.usageByAgent();
  }

  private insertTask<T>(task: TaskState, prepareFiles?: () => T): T | undefined {
    if (this.retainedTurns) return this.retainedTurns.create(task, prepareFiles);
    return this.db.transaction(() => {
      this.db.insertTask(task);
      return prepareFiles?.();
    });
  }

  // ---- task lifecycle ----
  // Both creation retries and routine acknowledgement recovery consult the durable receipt.
  createdTask(req: CreateTaskRequest): TaskState | undefined {
    if (!req.clientRequestId) return undefined;
    const id = (this.pinkySource ? "p_" : "t_") + req.clientRequestId;
    const original = req.origin === "pinky" ? this.db.getTask(id)?.sessionControl?.pinkySwitch : undefined;
    const native = original ? undefined : this.retainedTurns;
    // Older clients retried creation with the selected project id. Keep old receipts valid.
    const repoId = req.origin === "pinky" && this.db.getTask(id)?.repoId === PINKY_WORKSPACE_ID ? PINKY_WORKSPACE_ID : req.repoId;
    const receipt = native?.creation(id, repoId, req.agent, req.prompt);
    const existing = (!native || receipt === true) ? this.db.getTask(id) : undefined;
    if (receipt === false || existing && !native && (existing.repoId !== repoId || (original?.initialAgent ?? existing.agent) !== req.agent || existing.prompt !== req.prompt)) {
      throw badRequest("Creation request ID is already in use.");
    }
    if (!existing) return undefined;
    if (existing.origin !== req.origin) throw badRequest("Creation request ID is already in use.");
    const boundId = original?.initialAccountId ?? existing.sessionControl?.accountId ?? "local-" + existing.agent;
    if (req.accountId && req.accountId !== boundId) throw badRequest("Creation request ID is already in use.");
    if (!this.cache.has(id)) this.cache.set(id, existing);
    return this.getTask(id);
  }

  openPinkyHome(input: PinkyHomeRequest): TaskState {
    if (!this.pinkySource) throw badRequest("Open Pinky from its own room.");
    const existing = this.pinkyHome();
    const task = existing ?? this.createConversation({ ...input, repoId: PINKY_WORKSPACE_ID, origin: "pinky", title: "Pinky", prompt: "" }, "p_home_" + this.ids.uuid());
    if (!this.db.eventCursor(task.taskId)) this.postPinkyMessage(task, "welcome", pinkyText[this.pinkyLanguage() ?? "en"].welcome, Date.now());
    return task;
  }

  createTask(req: CreateTaskRequest): TaskState {
    if (!req.pinkyReminder) return this.createConversation(req);
    if (!this.pinkySource || req.origin !== "pinky" || !req.clientRequestId || !req.prompt.trim() || req.prompt.length > 2000 || req.skills?.length || req.images?.length)
      throw badRequest("Send this reminder as a Pinky message.");
    const existing = this.createdTask(req);
    if (!existing && req.pinkyReminder.at <= Date.now()) throw badRequest("Choose a future reminder time.");
    const task = existing ?? this.createConversation(req, "p_" + req.clientRequestId);
    return this.schedulePinkyReminder(task.taskId, { ...req.pinkyReminder, text: req.prompt, clientMessageId: req.clientRequestId });
  }

  private createConversation(req: CreateTaskRequest, homeId?: string): TaskState {
    const existing = this.createdTask(req);
    if (existing) return existing;
    if (Boolean(this.pinkySource) !== (req.origin === "pinky")) throw badRequest("Use the conversation’s own room.");
    if (!homeId && req.origin === "pinky") brainProvider(req.agent, req.pinkyDevice);
    if (req.pinkyDevice && !this.pinkySource) throw badRequest("Reminder settings belong to a Pinky conversation.");
    const requestedId = req.clientRequestId ? (this.pinkySource ? "p_" : "t_") + req.clientRequestId : undefined;
    this.assertTaskAdmission();
    if (!AGENT_KINDS.includes(req?.agent)) throw badRequest("Unknown task agent");
    const images = sanitizeImages(req.images);
    if (!homeId && !req.prompt.trim() && !images?.length && !req.skills?.length) throw badRequest("prompt is required");
    const taskId = homeId ?? requestedId ?? this.ids.next(this.pinkySource ? "p_" : "t");
    const repo = req.origin === "pinky"
      ? { id: PINKY_WORKSPACE_ID, path: this.nativeSession.pinkyWorkspace(taskId), name: "Pinky", vcs: "none" as const, defaultBaseRef: "", createdAt: 0 }
      : this.spaces.findRepo(req.repoId);
    if (!repo) throw badRequest(`no such repo: ${req.repoId}`);

    const accounts = this.listAccounts();
    const plan = this.retainedTurns?.planCreation({ agent: req.agent, accounts: accounts.accounts,
      selected: req.accountId, defaultAccount: accounts.defaults[repo.id]?.[req.agent], isolate: req.isolate, vcs: repo.vcs });
    const account = this.retainedTurns ? plan?.account : taskAccount(accounts, req.agent, repo.id, req.accountId);
    if (!account) throw badRequest("Choose an available account for this task.");
    const home = this.accountProfiles?.directory(account.id) ?? this.nativeSession.home(req.agent);
    const now = Date.now();
    // Worktree isolation is opt-in (req.isolate): a git task that asks for it
    // gets its own worktree+branch — created first, so a failure aborts the task
    // (caller gets 500). Otherwise (the default, and always for plain folders /
    // vcs "none") the task runs in place: the registered directory is its stable
    // cwd and there is no branch.
    const wt =
      (plan?.isolate ?? (req.isolate && repo.vcs !== "none")) ? this.worktrees.create(repo, taskId, Boolean(requestedId)) : undefined;
    const skills = req.skills?.map(skill => {
      const path = wt && skill.path?.startsWith(repo.path + "/") ? wt.path + skill.path.slice(repo.path.length) : skill.path;
      return { ...skill, path, id: this.ids.digest(JSON.stringify([req.agent, home, skill.name, path])) };
    });
    const task: TaskState = {
      taskId,
      repoId: repo.id,
      agent: req.agent,
      title: req.title || (!req.prompt ? skills?.[0]?.name || images?.[0]?.file?.name : undefined),
      origin: req.origin,
      prompt: req.prompt,
      skills,
      status: homeId ? "idle" : "queued",
      interrupted: false,
      sessionControl: { owner: "palmagent", home, accountId: account.id, accountName: account.name, authoredPrompt: req.authoredText || (!req.prompt ? true : undefined), transcript: "", cursor: 0, prefixHash: this.nativeSession.emptyTranscriptHash },
      branch: wt?.branch,
      worktreePath: wt?.path ?? repo.path,
      permission: req.permission ?? defaultPermission(req.agent),
      model: req.model ?? defaultModel(req.agent, this.defaults),
      effort: req.effort ?? defaultEffort(req.agent, this.defaults),
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now,
    };
    // A retry (including a retained Routine delivery) must never observe a
    // creation receipt without the initial prompt. File references require
    // the Task row first, so retain the outer transaction for that path.
    const prompt = (attachments?: ReturnType<AttachmentStorage["save"]>) => ({
      subtype: "dispatch", text: req.prompt, authoredText: req.authoredText, imageOnly: req.imageOnly,
      skills, attachments, images: images?.length || undefined, messageId: req.clientRequestId,
    });
    const save = images?.length ? () => this.attachments.save(taskId, images) : undefined;
    const native = this.retainedTurns;
    let initial: EventRow[] = [];
    if (homeId) this.insertTask(task, save);
    else if (native) initial = [native.dispatch(task, prompt, save)];
    else initial = this.db.transaction(() => {
      this.db.insertTask(task);
      return this.syntheticRows(task, prompt(save?.()));
    });
    this.cache.set(taskId, task);
    this.hub.emitReadChange({ type: "read-change", usage: true });
    this.broadcastTask(task.taskId);
    if (homeId) return task;
    for (const row of initial) this.hub.emitEvent(row);
    void this.execution.run(task, req.prompt, undefined, images, undefined, skills, undefined, req.pinkyDevice); // new session
    return task;
  }

  followup(id: string, prompt: string, rawImages?: unknown, model?: string, effort?: string, permission?: string): TaskState {
    this.assertTaskAdmission();
    const task = this.getTask(id);
    const effect = this.nativeAction(task, "followup");
    if (!effect) this.assertSessionOwnership(task);
    if (effect === "shared" || !effect && task.sessionControl?.owner === "shared") {
      this.submitMessage(id, { clientMessageId: this.ids.uuid(), mode: "send", text: prompt, images: sanitizeImages(rawImages), expectedRunId: this.messages.state(id).runId,
        ...((model || effort || permission) ? { settings: { model, effort, permission } } : {}) });
      return task;
    }
    if (!prompt) throw badRequest("prompt is required");
    const images = sanitizeImages(rawImages);
    if (!effect && this.supervisor.has(id)) throw conflict("a turn is already active");
    if (!effect && task.status !== "idle" && task.status !== "failed") {
      throw conflict(`cannot follow up a ${task.status} task`);
    }
    const attachments = this.attachments.save(id, images);
    this.applySettings(task, model, effort, permission); // resumes with the new model/effort/permission if changed
    const nImages = images?.length ?? 0;
    this.emitSynthetic(task, { subtype: "followup", text: prompt, attachments, images: nImages || undefined });
    void this.execution.run(task, prompt, task.sessionId, images); // resume by id off the local transcript
    return task;
  }

  steer(id: string, text: string, rawImages?: unknown, model?: string, effort?: string, permission?: string): SteerResponse {
    if (!this.supervisor.has(id)) this.assertTaskAdmission();
    const task = this.getTask(id);
    const steering = this.nativeAction(task, "steer");
    if (!steering) {
      this.assertSessionOwnership(task);
      if (task.sessionControl?.owner === "shared") throw conflict("Use the message composer to send input to a shared session.");
      if (this.messages.state(id).compaction?.status === "running") throw conflict("Wait for context compaction to finish.");
    }
    if (!text) throw badRequest("text is required");
    const images = sanitizeImages(rawImages);
    const nImages = images?.length ?? 0;
    const accepts = steering ? steering !== "noop" : this.supervisor.has(id) || ["idle", "failed"].includes(task.status);
    const attachments = accepts
      ? this.attachments.save(id, images) : undefined;
    // Persist any model/effort/permission override up front — every turn reads it off the task.
    const settingsChanged = this.applySettings(task, model, effort, permission);
    const handle = this.supervisor.get(id);
    if (handle) {
      // A running process can't adopt new flags, so a changed model/effort must
      // run as a fresh resumed turn rather than a mid-turn injection.
      if (settingsChanged) {
        const q = this.pendingSteer.get(id) ?? [];
        q.push({ text, images: images ?? [] });
        this.pendingSteer.set(id, q); this.persistControl(id);
        // Claude can interrupt now so the new settings take effect immediately;
        // Codex can't, so the queued steer chains when the current turn ends.
        this.steerRestart.add(id); this.persistControl(id);
        const restarted = handle.interrupt();
        if (!restarted) { this.steerRestart.delete(id); this.persistControl(id); }
        this.emitSynthetic(task, {
          subtype: "steer", injected: false, queued: true, restarted, text,
          model: task.model, effort: task.effort, permission: task.permission, attachments, images: nImages || undefined,
        });
        return { injected: false, queued: true, restarted };
      }
      // Claude: control_request interrupt (true). Codex: no channel (false).
      if (task.origin !== "pinky" && handle.steer(text, images)) {
        this.emitSynthetic(task, { subtype: "steer", injected: true, text, attachments, images: nImages || undefined });
        return { injected: true, queued: false };
      }
      const q = this.pendingSteer.get(id) ?? [];
      q.push({ text, images: images ?? [] });
      this.pendingSteer.set(id, q); this.persistControl(id);
      this.emitSynthetic(task, { subtype: "steer", injected: false, queued: true, text, attachments, images: nImages || undefined });
      return { injected: false, queued: true };
    }
    // A steer can resume an idle turn.
    if (steering ? steering === "followup" : task.status === "idle" || task.status === "failed") {
      this.emitSynthetic(task, { subtype: "steer", injected: false, queued: false, text, attachments, images: nImages || undefined, note: "ran as follow-up" });
      void this.execution.run(task, text, task.sessionId, images);
      return { injected: false, queued: false };
    }
    this.emitSynthetic(task, { subtype: "steer", injected: false, queued: false, text, note: `ignored in ${task.status}` });
    return { injected: false, queued: false };
  }

  approve(id: string, decision: string, scope?: string, requestId?: string | null): TaskState | Promise<TaskState> {
    const task = this.getTask(id);
    const approval = this.nativeAction(task, "approve", requestId);
    if (!approval) this.assertSessionOwnership(task);
    if (!approval && requestId !== undefined && (task.status !== "awaiting_approval" || (task.pendingApproval?.requestId ?? null) !== requestId)) {
      throw conflict("This approval request is no longer pending.");
    }
    if (approval === "shared" || !approval && task.sessionControl?.owner === "shared") return this.approveShared(task, decision);
    const pending = task.pendingApproval;
    const handle = this.supervisor.get(id);
    const unavailable = () => conflict("Approval delivery could not be confirmed. Check the conversation before trying again.");
    if (pending && this.retainedTurns && handle?.confirmApproval && (decision === "approve" || decision === "deny")) {
      return handle.confirmApproval(decision, pending.requestId, scope).then(delivered => {
        if (!delivered) throw unavailable();
        // A release-matched host journals the approval before its receipt.
        // A retained older host may only acknowledge the command.
        if (this.shuttingDown || task.pendingApproval?.requestId !== pending.requestId) return task;
        return this.recordApproval(task, decision, scope);
      });
    }
    if (pending && !handle?.approve(decision, scope, pending.requestId)) throw unavailable();
    return this.recordApproval(task, decision, scope);
  }

  private recordApproval(task: TaskState, decision: string, scope?: string) {
    const id = task.taskId, pending = task.pendingApproval;
    const now = Date.now();
    const body = pending ? JSON.stringify({ request: pending, scope }) : scope ? JSON.stringify({ scope }) : null;
    if (this.retainedTurns) {
      this.inputReceipt(task, { action: "approve", requestId: pending?.requestId, body, decision, now },
        { subtype: "approval", decision, scope, request: pending });
      return task;
    }
    const status = task.status === "awaiting_approval" ? "running" : task.status;
    this.commitTask(task, { pendingApproval: undefined, status, updatedAt: now }, () => {
      this.metadata.insertApproval(id, null, body, decision, now);
      if (pending) this.metadata.setTaskPendingApproval(id, undefined, now);
      this.metadata.setTaskStatus(id, status, task.interrupted, now);
    }, { subtype: "approval", decision, scope, request: pending });
    return task;
  }

  // Answer a pending AskUserQuestion: hand the picks to the live turn (which
  // writes the control_response that unblocks the CLI), record the answer as a
  // synthetic event (shown as a "You" bubble), clear the pending question, and
  // resume `running`. 409 if the task isn't actually paused on a question.
  async answer(id: string, req: AnswerRequest): Promise<TaskState> {
    const task = this.getTask(id);
    const answer = this.nativeAction(task, "answer", req?.requestId);
    if (!answer) this.assertSessionOwnership(task);
    if (!answer && task.status !== "awaiting_input") throw conflict(`task is not awaiting input (${task.status})`);
    if (!req?.requestId) throw badRequest("requestId is required");
    const handle = this.supervisor.get(id);
    if (!answer && task.pendingInput?.requestId !== req.requestId) throw conflict("no matching pending question to answer");
    if (answer === "shared" || !answer && task.sessionControl?.owner === "shared") {
      if (!await this.sharedConnections.get(id)?.answer(req)) throw conflict("Answer delivery could not be confirmed. Check the shared session before retrying.");
      await this.refreshShared(task);
      return task;
    }
    if (!await handle?.answer(req)) throw conflict("Answer delivery could not be confirmed. The question has been kept; check the conversation before trying again.");
    // The turn may finish, stop, or ask another question while delivery is pending.
    // Independent hosts also replay a durable answer event, including across restarts.
    if (!this.shuttingDown) this.resolveInput(task, req.requestId, {
      subtype: "answer", requestId: req.requestId, answers: req.answers, response: req.response,
    });
    return task;
  }

  private inputReceipt(task: TaskState, receipt: import("../ports/outbound/retained-turns.js").InputReceipt, event?: object) {
    if (event) this.db.prepareConversation(task.taskId);
    const { status, rows } = this.retainedTurns!.transaction(() => {
      const status = this.retainedTurns!.settleInput(task.taskId, receipt);
      return { status, rows: status && event ? this.syntheticRows(task, event) : [] };
    });
    if (!status) return false;
    if (receipt.action === "approve") task.pendingApproval = undefined;
    else task.pendingInput = undefined;
    Object.assign(task, { status, updatedAt: receipt.now });
    if (rows.length) this.refreshContextUsage(task);
    this.broadcastTask(task.taskId);
    for (const row of rows) this.hub.emitEvent(row);
    return true;
  }
  private resolveInput(task: TaskState, requestId: string, response?: object): boolean {
    if (task.pendingInput?.requestId !== requestId) return false;
    const now = Date.now();
    if (this.retainedTurns) return this.inputReceipt(task, { action: "answer", requestId, now }, response);
    const status = task.status === "awaiting_input" ? "running" : task.status;
    this.commitTask(task, { pendingInput: undefined, status, updatedAt: now }, () => {
      this.metadata.setTaskPendingInput(task.taskId, undefined, now);
      this.metadata.setTaskStatus(task.taskId, status, task.interrupted, now);
    }, response);
    return true;
  }

  private nativeAction(task: TaskState, action: TaskAction, expectedRunId?: string | null) {
    return this.retainedTurns?.taskAction(task.taskId, {action, expected: expectedRunId === undefined ? undefined : { id: expectedRunId }, connected: this.sharedConnected(task),
      handle: this.supervisor.has(task.taskId), now: this.timing.now()});
  }

  private applyNativeControl(task: TaskState, action: "stop" | "cancel" | "archive", expectedRunId?: string | null) {
    const id = task.taskId;
    const apply = () => {
      const effect = this.nativeAction(task, action, expectedRunId)!;
      const note = effect === "interrupt" ? "turn interrupt requested" : effect === "dequeue" ? "dequeued before start" : undefined;
      return {effect, rows: note ? this.syntheticRows(task, {subtype: "stop", note}) : []};
    };
    if (action === "stop") this.db.prepareConversation(id);
    const {effect, rows} = action === "stop" ? this.retainedTurns!.transaction(apply) : apply();
    if (effect === "shared") return this.stopShared(task, action === "cancel");
    if (effect === "noop") return task;
    Object.assign(task, this.db.getTask(id)!);
    if (effect === "cancel" || effect === "archive") {
      const side = this.sideChats?.get(id);
      if (side) this.sideChats?.end(id, side.id);
    }
    if (effect === "interrupt" || effect === "cancel") {
      this.pendingSteer.delete(id);
      if (effect === "interrupt") this.stopping.add(id);
      this.persistControl(id);
    }
    this.broadcastTask(task.taskId);
    for (const row of rows) this.hub.emitEvent(row);
    const handle = this.supervisor.get(id);
    if (effect === "interrupt" && !handle?.interrupt()) handle?.cancel();
    if (effect === "cancel" && handle) handle.cancel();
    if (effect === "archive") { this.sharedConnections.get(id)?.close(); this.sharedConnections.delete(id); }
    if (effect === "archive" || effect === "cancel" && !handle) this.cleanupWorktree(task);
    return task;
  }

  // Stop = interrupt the current turn but keep the task resumable. Unlike
  // cancel, the worktree and session survive: the task settles
  // idle(interrupted=true) and a follow-up resumes off the CLI transcript.
  stop(id: string, expectedRunId?: string | null): TaskState | Promise<TaskState> {
    const task = this.getTask(id);
    if (this.retainedTurns) return this.applyNativeControl(task, "stop", expectedRunId);
    if (expectedRunId !== undefined && (task.messageQueue?.runId ?? null) !== expectedRunId)
      throw conflict("The active turn changed. Review it before stopping.");
    this.assertSessionOwnership(task);
    if (task.sessionControl?.owner === "shared") return this.stopShared(task, false);
    if (isClosedTaskStatus(task.status)) {
      throw conflict(`cannot stop a ${task.status} task`);
    }
    this.messages.pause(id);
    const handle = this.supervisor.get(id);
    if (handle) {
      this.pendingSteer.delete(id); this.persistControl(id); // stop wins over a queued codex steer
      this.stopping.add(id); this.persistControl(id);
      this.emitSynthetic(task, { subtype: "stop", note: "turn interrupt requested" });
      // Claude: graceful control_request interrupt. Codex: no channel → SIGINT
      // (rollouts persist incrementally, so SIGINT-then-resume works).
      if (!handle.interrupt()) handle.cancel();
      return task; // settles via finishTurn when the child exits
    }
    if (task.status === "queued") {
      // Never started — leave the queue (runTurn's post-acquire check bails).
      // Like crash-while-queued, the un-run prompt is not auto-executed later.
      this.transition(task, "idle", { interrupted: true });
      this.emitSynthetic(task, { subtype: "stop", note: "dequeued before start" });
      this.messages.stopWaiting(id);
    }
    return task; // idle/failed: nothing to stop (idempotent)
  }

  cancel(id: string): TaskState | Promise<TaskState> {
    const task = this.getTask(id);
    if (task.origin === "pinky" && this.hasPinkyWork?.(id)) throw conflict("Finish or stop work in Pinky Activity first.");
    if (this.retainedTurns) return this.applyNativeControl(task, "cancel");
    this.assertSessionOwnership(task);
    if (task.sessionControl?.owner === "shared") return this.stopShared(task, true);
    if (isClosedTaskStatus(task.status)) return task; // idempotent
    this.messages.pause(id);
    this.pendingSteer.delete(id); this.persistControl(id);
    const handle = this.supervisor.get(id);
    this.transition(task, "cancelled");
    if (handle) {
      handle.cancel(); // SIGINT; finishTurn() removes the worktree once it exits
    } else {
      if (this.messages.state(id).compaction?.status === "running") this.messages.stopWaiting(id);
      this.cleanupWorktree(task); // no process held — clean up now
    }
    return task;
  }

  archive(id: string): TaskState {
    const task = this.getTask(id);
    if (task.origin === "pinky" && this.hasPinkyWork?.(id)) throw conflict("Finish or stop work in Pinky Activity first.");
    if (this.retainedTurns) return this.applyNativeControl(task, "archive") as TaskState;
    this.assertSessionOwnership(task);
    if (task.sessionControl?.owner === "shared") {
      if (!["idle", "failed"].includes(task.status)) throw conflict("Stop the shared turn before archiving.");
      this.sharedConnections.get(id)?.close(); this.sharedConnections.delete(id);
    }
    if (task.status === "archived") return task; // idempotent
    if (this.messages.state(id).compaction?.status === "running") throw conflict("Stop context compaction before archiving.");
    if (this.supervisor.has(id)) throw conflict("cancel the active turn before archiving");
    this.messages.pause(id);
    this.transition(task, "archived");
    this.cleanupWorktree(task);
    return task;
  }

  private afterCommit(task: TaskState, rows: EventRow[]) {
    const event = rows[0].event;
    if (event.kind === "status" || event.kind === "approval_request" || event.kind === "question" || event.sessionId && event.sessionId !== task.sessionId) {
      const previous = task.status, saved = this.db.getTask(task.taskId)!;
      const changed = previous !== saved.status || saved.updatedAt !== task.updatedAt || task.sessionId !== saved.sessionId
        || JSON.stringify(saved.contextUsage) !== JSON.stringify(task.contextUsage) || event.kind === "status" && (event.payload as { subtype?: string } | null)?.subtype === "message_delivered"
        || event.kind === "question" || event.kind === "approval_request";
      Object.assign(task, saved);
      if (changed) this.broadcastTask(task.taskId);
      if (previous === "running" && event.kind === "question") this.notifyPush(task, { kind: "input", question: event.payload });
      if (previous === "running" && event.kind === "approval_request") this.notifyPush(task, { kind: "approval" });
    }
    if (event.kind === "result") this.hub.emitReadChange({ type: "read-change", usage: true });
    if (event.kind === "tool_result") this.refreshPrs(task);
    task.lastActivityAt = event.ts;
    this.publishReplyEvents(task, rows);
  }

  // Recovery preserves evidence callbacks even when Go skips projected text.
  // Persist task effects only for lines beyond the recovery baseline.
  private onRaw(task: TaskState, raw: RawEvent, rawSeq: number | undefined, replayed: boolean): void {
    if (this.shuttingDown) return;
    const status = raw.kind === "status" ? raw.payload as { subtype?: string; providerTitle?: string | null; runId?: string; message?: string } | null : undefined;
    if (!replayed && task.origin === "pinky" && status?.subtype === "pinky_background" && typeof status.message === "string"
      && typeof status.runId === "string" && this.messages.state(task.taskId).runId === status.runId && !isClosedTaskStatus(task.status) && !this.stopping.has(task.taskId)) {
      this.beginPinkyBackgroundWork(task.taskId, status.runId, { message: status.message });
    }
    if (!replayed && !usesTemporaryCodexThread(task) && status?.providerTitle !== undefined && (typeof status.providerTitle === "string" || status.providerTitle === null)) {
      this.pendingTitleReads.delete(task.taskId);
      this.observeProviderTitle(task, status.providerTitle);
    }
    if (status?.subtype === "provider_title") {
      // The title has no transcript row, but still consumes a source sequence.
      if (this.retainedTurns && !replayed && rawSeq !== undefined) this.db.appendAgentEvents(task.taskId, [], rawSeq);
      return;
    }
    const now = Date.now();
    const output = raw.kind === "tool_result" || raw.kind === "tool_call" || raw.kind === "status" ? extractOutputImages(raw.payload) : { payload: raw.payload, images: [] };
    if (raw.kind === "tool_result" || raw.kind === "tool_call" || raw.kind === "status") raw = { ...raw, payload: output.payload };
    const event = { ...raw, agent: task.agent, ts: now };

    const events = [event, ...output.images.map((image) => ({ ...event, kind: "output_image" as const, payload: toolImagePayload(image, event) }))];
    if (!replayed) this.acceptDeliveredImages(task, events);
    if (this.retainedTurns && !replayed) {
      const payload = event.kind === "status" ? event.payload as { subtype?: string; messageId?: string; requestId?: string } | null : undefined;
      const rows = this.db.appendAgentEvents(task.taskId, events, rawSeq, {
        independent: !!this.backend.independent, sessionId: event.sessionId, subtype: typeof payload?.subtype === "string" ? payload.subtype : undefined,
        messageId: typeof payload?.messageId === "string" ? payload.messageId : undefined,
        requestId: typeof payload?.requestId === "string" ? payload.requestId : undefined,
      });
      if (!rows.length) return;
      this.afterCommit(task, rows);
      return;
    }

    if (event.sessionId && task.sessionId !== event.sessionId) {
      this.metadata.setTaskSession(task.taskId, event.sessionId, now);
      task.contextUsage = undefined;
      task.sessionId = event.sessionId; // capture claude session_id / codex thread_id
      this.broadcastTask(task.taskId);
    }

    if (replayed) return;

    if (event.kind === "status") {
      const p = event.payload as { subtype?: string; messageId?: string; requestId?: string };
      if (p.subtype === "message_delivered" && p.messageId) this.messages.delivered(task.taskId, p.messageId);
      if (p.subtype === "approval_resolved" && p.requestId && task.pendingApproval?.requestId === p.requestId) {
        const status = task.status === "awaiting_approval" ? "running" : task.status;
        this.commitTask(task, { pendingApproval: undefined, status, updatedAt: now }, () => {
          this.metadata.setTaskPendingApproval(task.taskId, undefined, now);
          this.metadata.setTaskStatus(task.taskId, status, task.interrupted, now);
        });
      }
      if ((p.subtype === "answer" || p.subtype === "input_resolved") && p.requestId) this.resolveInput(task, p.requestId);
    }

    if (this.backend.independent && task.status !== "cancelled" && event.kind === "status") {
      const subtype = (event.payload as { subtype?: string }).subtype;
      if (subtype === "execution_queued") this.transition(task, "queued");
      if (subtype === "execution_started") this.transition(task, "running");
    }
    if (event.kind === "approval_request" && task.status === "running") {
      const request = event.payload;
      this.commitTask(task, { pendingApproval: request, status: "awaiting_approval", updatedAt: now }, () => {
        this.metadata.setTaskPendingApproval(task.taskId, request, now);
        this.metadata.setTaskStatus(task.taskId, "awaiting_approval", task.interrupted, now);
      });
      this.notifyPush(task, { kind: "approval" });
    }
    // AskUserQuestion (Claude): the turn is paused waiting for the user to answer.
    // Stash the question on the task (mem + DB) so the inbox/detail can render the
    // tap-to-answer UI, and notify the phone. The handle.answer() resumes the turn.
    if (event.kind === "question") {
      const qr = event.payload;
      const wasRunning = task.status === "running";
      const status = wasRunning ? "awaiting_input" : task.status;
      this.commitTask(task, { pendingInput: qr, status, updatedAt: now }, () => {
        this.metadata.setTaskPendingInput(task.taskId, qr, now);
        this.metadata.setTaskStatus(task.taskId, status, task.interrupted, now);
      });
      if (wasRunning) this.notifyPush(task, { kind: "input", question: qr });
    }

    // Commit all images from this source line with the event and replay cursor.
    // A restart cannot preserve the cursor while dropping an image from that line.
    const rows = this.db.appendAgentEvents(task.taskId, events, rawSeq);
    if (rows.some(row => row.event.kind === "result")) this.hub.emitReadChange({ type: "read-change", usage: true });
    if (event.kind === "tool_result") this.refreshPrs(task);
    if (event.kind === "status") this.refreshContextUsage(task);
    task.lastActivityAt = now;
    this.publishReplyEvents(task, rows);
  }

  private refreshContextUsage(task: TaskState): void {
    const usage = this.db.getTask(task.taskId)?.contextUsage;
    if (JSON.stringify(usage) === JSON.stringify(task.contextUsage)) return;
    task.contextUsage = usage;
    this.broadcastTask(task.taskId);
  }

  private refreshPrs(task: TaskState): void {
    const saved = this.db.getTask(task.taskId);
    const prs = saved?.prs;
    if (JSON.stringify(prs) === JSON.stringify(task.prs)) return;
    task.prs = prs;
    task.updatedAt = saved?.updatedAt ?? task.updatedAt;
    task.prUrl = prs?.[0]?.url;
    this.broadcastTask(task.taskId);
    this.requestPrRefresh?.(task.taskId);
  }

  private finishTurn(task: TaskState, evidence: TurnEvidence): void {
    if (this.shuttingDown) return;
    if (task.agent === "claude" || !task.providerTitle) void this.refreshProviderTitles([task]);
    const stopped = this.stopping.delete(task.taskId);
    // The turn is over — no question can be pending anymore (e.g. Stop while
    // awaiting_input, or the CLI declined). Clear it so the UI drops the answer form.
    if ((!this.retainedTurns || stopped || task.status === "cancelled") && (task.pendingInput || task.pendingApproval)) {
      const now = Date.now();
      this.metadata.transaction(() => {
        this.metadata.setTaskPendingInput(task.taskId, undefined, now);
        this.metadata.setTaskPendingApproval(task.taskId, undefined, now);
      });
      Object.assign(task, { pendingInput: undefined, pendingApproval: undefined });
    }
    // A steer that changed model/effort interrupted this turn on purpose so the
    // queued steer can resume with the new flags — its aborted result is not a
    // real failure (which would suppress the chain below).
    const steerRestart = this.steerRestart.delete(task.taskId);
    // Normal completion changes no control flags and needs no execution-store writer.
    if (stopped || steerRestart) this.persistControl(task.taskId);

    if (task.status === "cancelled") {
      if (this.messages.state(task.taskId).compaction?.status === "running") this.messages.finish(task.taskId, true, false, "Context compaction was cancelled.");
      this.cleanupWorktree(task);
      this.broadcastTask(task.taskId);
      return;
    }
    if (stopped) {
      // User-requested stop: always resumable, never failed (the interrupt's
      // aborted result / SIGINT exit must not count as an error). No steer
      // chaining, no push — the user did this themselves.
      this.transition(task, "idle", { interrupted: true });
      this.messages.finish(task.taskId, true, false, "Context compaction was stopped.");
      return;
    }
    const state = this.messages.state(task.taskId);
    const compacting = state.compaction?.status === "running";
    const background = task.origin === "pinky" && state.runId && !steerRestart
      ? this.db.pinkyBackgroundReply(task.taskId, state.runId) : undefined;
    const failed = evidence.failed ?? turnFailed(evidence, compacting, steerRestart);
    const now = Date.now(), status = failed ? "failed" : "idle";
    if (compacting && !failed) this.db.prepareConversation(task.taskId);
    const outcomeKind = failed ? "failed" : background?.answered ? "finished" : "unconfirmed";
    const outcome = background && pinkyText[this.pinkyLanguage() ?? "en"][outcomeKind];
    const commit = () => {
      if (this.retainedTurns) this.retainedTurns.finishTurn(task.taskId, failed, now, evidence.failureMessage);
      else {
        this.metadata.setTaskStatus(task.taskId, status, task.interrupted, now);
        this.messages.finish(task.taskId, failed, false, evidence.failureMessage, false);
      }
      if (background && outcome && (failed || !background.answered)) return this.db.appendAgentEvents(task.taskId, [{
        taskId: task.taskId, agent: task.agent, kind: "assistant_text", ts: now,
        payload: { text: outcome, phase: "final", messageId: "pinky-note:outcome:" + state.runId, replyTo: background.replyTo },
      }]);
      return compacting && !failed ? this.db.appendAgentEvents(task.taskId, [{
        taskId: task.taskId, agent: task.agent, kind: "status", sessionId: task.sessionId,
        payload: { subtype: "context_compacted" }, ts: now,
      }]) : [];
    };
    const rows = this.retainedTurns ? this.retainedTurns.transaction(commit) : this.db.transaction(commit);
    Object.assign(task, { status, updatedAt: now, pendingApproval: undefined, pendingInput: undefined });
    if (rows.length) this.refreshContextUsage(task);
    this.broadcastTask(task.taskId);
    for (const row of rows) this.hub.emitEvent(row);

    // Legacy-client compatibility: old steers drain separately from the explicit queue.
    const pending = this.pendingSteer.get(task.taskId);
    const chains = !failed && !!pending && pending.length > 0;
    if (chains && pending) {
      this.pendingSteer.delete(task.taskId); this.persistControl(task.taskId);
      void this.execution.run(
        task,
        pending.map((p) => p.text).join("\n"),
        task.sessionId,
        pending.flatMap((p) => p.images),
      );
    }
    if (!chains && !failed) this.messages.pump(task.taskId);
    // A promised follow-up belongs to this run even if the room is busy again.
    if (outcome && state.runId) {
      this.notifyPinkyOutcome(task.taskId, state.runId, outcome);
    } else if ((task.origin !== "pinky" || failed) && !chains && !this.messages.state(task.taskId).runId) {
      this.notifyPush(task, failed ? { kind: "failed" } : { kind: "finished", prUrl: task.prUrl });
    }
  }

  private persistControl(taskId: string) {
    this.backend.saveControl?.(taskId, { stopping: this.stopping.has(taskId), steerRestart: this.steerRestart.has(taskId), pendingSteer: this.pendingSteer.get(taskId) ?? [] });
  }

  // ---- helpers ----
  private get metadata(): TaskMetadata {
    return this.retainedTurns?.metadata ?? this.db;
  }
  private commitTask(task: TaskState, patch: Partial<TaskState>, persist: () => void, event?: object): void {
    const write = () => {
      this.metadata.transaction(persist);
      return event ? this.syntheticRows(task, event) : [];
    };
    if (event) this.db.prepareConversation(task.taskId);
    const rows = event ? (this.retainedTurns ? this.retainedTurns.transaction(write) : this.db.transaction(write)) : write();
    Object.assign(task, patch);
    if (rows.length) this.refreshContextUsage(task);
    this.broadcastTask(task.taskId);
    for (const row of rows) this.hub.emitEvent(row);
  }

  // Apply a model / effort / permission override onto the task (persisted; every
  // turn reads them off the task). Per field: undefined = leave as-is, "" = reset
  // to the agent's default (clear the override), any other value = set it.
  // Returns whether anything actually changed.
  private applySettings(task: TaskState, model?: string, effort?: string, permission?: string): boolean {
    const nextModel = model === undefined ? task.model : model === "" ? defaultModel(task.agent, this.defaults) : model;
    const nextEffort = effort === undefined ? task.effort : effort === "" ? defaultEffort(task.agent, this.defaults) : effort;
    const nextPermission =
      permission === undefined ? task.permission : permission === "" ? defaultPermission(task.agent) : permission;
    if (nextModel === task.model && nextEffort === task.effort && nextPermission === task.permission) return false;
    const now = Date.now();
    this.metadata.setTaskSettings(task.taskId, nextModel, nextEffort, nextPermission, now);
    Object.assign(task, { model: nextModel, effort: nextEffort, permission: nextPermission, updatedAt: now });
    this.refreshContextUsage(task);
    this.broadcastTask(task.taskId);
    return true;
  }

  private transition(task: TaskState, status: TaskStatus, opts?: { interrupted?: boolean }): void {
    const now = Date.now();
    const interrupted = opts?.interrupted ?? task.interrupted;
    this.metadata.setTaskStatus(task.taskId, status, interrupted, now);
    Object.assign(task, { status, interrupted, updatedAt: now });
    if (isClosedTaskStatus(status)) {
      const side = this.sideChats?.get(task.taskId);
      if (side) this.sideChats?.end(task.taskId, side.id);
    }
    if (status === "archived") task.pinnedAt = undefined;
    this.broadcastTask(task.taskId);
  }

  private syntheticRows(task: TaskState, payload: unknown) {
    const now = Date.now();
    return this.db.appendAgentEvents(task.taskId, [
      { taskId: task.taskId, agent: task.agent, kind: "status", sessionId: task.sessionId, payload, ts: now },
    ]);
  }
  private emitSynthetic(task: TaskState, payload: unknown): void {
    const rows = this.syntheticRows(task, payload);
    this.refreshContextUsage(task);
    for (const row of rows) this.hub.emitEvent(row);
  }

  private cleanupWorktree(task: TaskState): void {
    // No branch = plain-folder task: its cwd is the registered directory
    // itself — never remove it.
    if (!task.worktreePath || !task.branch) return;
    const repo = this.spaces.findRepo(task.repoId);
    if (repo) {
      const remove = () => this.worktrees.remove(repo, { branch: task.branch!, path: task.worktreePath! });
      if (this.terminalLifecycle) this.terminalLifecycle.cleanup(task.worktreePath, task.taskId, remove);
      else remove();
    }
  }

  private broadcastTask(id: string): void {
    const task = this.cache.get(id);
    if (task) this.hub.emitTaskChanges([this.withMessageQueue(task)], []);
  }

  deliverPinkyDecision(id: string, key: string, sourceKey: number, text: string) {
    const task = this.cache.get(id);
    if (!task || task.origin !== "pinky" || isClosedTaskStatus(task.status)) return false;
    const seq = this.postPinkyMessage(task, "decision:" + key, text, this.timing.now(), this.pinkyReply(id, sourceKey));
    if (seq) this.notifyPinkyOutcome(id, key, text);
    return seq || -1;
  }

  recordPinkyResponse(id: string, key: string, text: string, replyKey?: number, pinkyChoice?: PinkyChoice, pinkySelections?: string[]) {
    const task = this.cache.get(id);
    const messageId = "pinky-response:" + key;
    if (!task || task.origin !== "pinky" || this.db.hasSessionImport(id, messageId)) return;
    const now = this.timing.now();
    const rows = this.db.importSessionEvents(task, [{ kind: "status", taskId: id, agent: task.agent, ts: now,
      payload: { subtype: "followup", messageId, text, authoredText: true, pinkyChoice, pinkySelections,
        replyTo: replyKey ? this.pinkyReply(id, replyKey) : undefined } }], [messageId]);
    task.lastActivityAt = now;
    this.publishReplyEvents(task, rows);
    this.broadcastTask(id);
  }

  pinkyWorkerAnswers(id: string, runId: string) {
    const task = this.cache.get(id);
    if (!task || task.origin !== "pinky" || isClosedTaskStatus(task.status)) return [];
    return this.db.pinkyWorkerAnswers(id, runId);
  }

  deliverPinkyWorker(id: string, runId: string, sourceKey: number, text: string, choices: string) {
    const task = this.cache.get(id);
    if (!task || task.origin !== "pinky" || isClosedTaskStatus(task.status)) return;
    const body = choices + (text || pinkyText[this.pinkyLanguage() ?? "en"].unconfirmed);
    const key = this.postPinkyMessage(task, "worker:" + runId, body, this.timing.now(), this.pinkyReply(id, sourceKey));
    if (key) this.notifyPinkyOutcome(id, runId, body);
    const receipt = key || this.db.pinkyMessageKey(id, "pinky-note:worker:" + runId);
    if (!receipt) throw conflict("Missing worker result receipt");
    return receipt;
  }

  capturePinkyWorkerOutputs(id: string, runId: string, outputs: { image: Set<string>; file: Set<string> },
    source: { cwd: string; directories?: string[]; session?: PreviewSession }) {
    const task = this.cache.get(id), previews = this.taskPreviews;
    if (!task || task.origin !== "pinky" || isClosedTaskStatus(task.status) || !previews) return;
    for (const path of outputs.file) {
      const key = replyFileKey(runId, path);
      const roots = [source.cwd, ...(path.startsWith("/") ? source.directories ?? [] : [])];
      for (const root of roots) {
        try {
          if (this.attachments.replyFile(id, key)) break;
          const bytes = previews.readReplyFile(root, path, source.session, true);
          if (bytes) this.attachments.saveReplyFile(id, key, bytes);
          break;
        } catch (error) {
          if (!(error instanceof ApplicationError) || error.code !== "not_found") break;
        }
      }
    }
    for (const path of outputs.image) {
      const key = workerImageKey(runId, path);
      if (this.attachments.deliveredImageId(id, key)) continue;
      try {
        let image;
        // Relative links belong to the worker's cwd, never a different Space.
        const roots = [source.cwd, ...(path.startsWith("/") ? source.directories ?? [] : [])];
        for (const root of roots) {
          try { image = previews.readImage(root, path, source.session); break; }
          catch (error) {
            if (!(error instanceof ApplicationError) || error.code !== "not_found") throw error;
          }
        }
        image ??= previews.readReplyImage?.(path);
        if (image) this.attachments.savePreview(id, key, image.bytes);
      } catch { /* Keep the result readable. Reply capture can retry an available output file. */ }
    }
  }

  private notifyPinkyOutcome(taskId: string, runId: string, body: string): void {
    this.push?.notify({ title: "Pinky", body, taskId, tag: "pinky-run:" + runId, url: `/#/pinky/${encodeURIComponent(taskId)}` });
  }

  private notifyPush(task: TaskState, note: TaskNotification): void {
    const language = task.origin === "pinky" ? this.pinkyLanguage() : undefined;
    const { status, body } = taskNotificationText(note, language);
    const title = `${task.agent} ${status}: ${headline(task)}`;
    this.push?.notify({ title, body, taskId: task.taskId, url: `/#/${task.origin === "pinky" ? "pinky" : "task"}/${task.taskId}` });
  }
}

function headline(task: TaskState): string {
  const t = taskTitle(task, task.taskId);
  return t.length > 60 ? t.slice(0, 57) + "…" : t;
}

function defaultModel(agent: AgentKind, defaults: TaskDefaults): string | undefined {
  return defaults.model[agent];
}

function defaultEffort(agent: AgentKind, defaults: TaskDefaults): string | undefined {
  return defaults.effort[agent];
}

function defaultPermission(agent: AgentKind): string {
  return DEFAULT_PERMISSION[agent];
}
