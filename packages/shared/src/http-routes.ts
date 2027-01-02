// Public request and response shapes. Keep provider objects and internal
// command envelopes outside this contract. Transport adapters select their
// status code types and JSON serialization at the boundary.
import type { z } from "zod";
import type { TerminalSession, TerminalCapabilities, CreateTerminalRequest } from "./terminals.js";
import type {
  AccountLimits,
  AgentKind,
  ConversationDetails,
  CreateRoutineSchema,
  CreateTaskSchema,
  FollowupSchema,
  MessageActionSchema,
  MessageQueue,
  ModelCatalogSource,
  PinkyActivity,
  PinkyMemoryState,
  AgentInstallationsResponse,
  AgentInstallation,
  EnrollTokenResponse,
  AuthMe,
  RoutineRunsResponse,
  TaskAccounts,
  ValidateRepoPathResponse,
  DiscoverReposResponse,
  FsListResponse,
  ReposResponse,
  SteerResponse,
  AuthenticationSchema,
  RegistrationSchema,
  ReauthenticationOptionsSchema,
  RegisterOptionsSchema,
  GitHubLoginStartSchema,
  RevokeDevicesSchema,
  RemovePasskeySchema,
  PinkyMemoryActionSchema,
  AnswerSchema,
  ApproveSchema,
  TaskAccountChangeSchema,
  TraceKind,
  TraceState,
  RoutineResponse,
  RoutinesResponse,
  SessionHandoffResponse,
  SteerSchema,
  SubmitMessageSchema,
  TaskActivityDetailsResponse,
  TaskHistoryChangesResponse,
  TaskHistoryResponse,
  TaskResponse,
  TasksResponse,
  TaskState,
  UpdateRoutineSchema,
  UpdateSettingsStatus,
  UsageResponse,
} from "./index.js";

type ByID = { param: { id: string } };
type AdmissionReceipt = { state: "accepted"; requestId: string | undefined };
type Route<Input, Output, Status = 200, Format = "json"> = {
  input: Input;
  output: Output;
  status: Status;
  outputFormat: Format;
};

export type HttpRoutes<StatusCode extends number = number, ContentfulStatusCode extends number = number> = {
  "/api/agents": { $get: Route<{}, AgentInstallationsResponse> };
  "/api/agents/:agent/limits": { $get: Route<{ param: { agent: AgentKind } }, AccountLimits> };
  "/api/agents/:agent/update": {
    $post: Route<{ param: { agent: AgentKind } } & { json: { expectedVersion: string } }, AgentInstallation, 202>;
  };
  "/api/agents/stream": { $get: Route<{}, {}, StatusCode, string> };
  "/api/auth/devices": {
    $get: Route<
      {},
      { devices: { id: string; label: string; current: boolean; createdAt: number; lastActiveAt: number | null }[] }
    >;
  };
  "/api/auth/devices/revoke": {
    $post: Route<
      { json: z.input<typeof RevokeDevicesSchema> },
      { devices: { id: string; label: string; current: boolean; createdAt: number; lastActiveAt: number | null }[] }
    >;
  };
  "/api/auth/enroll-token": { $post: Route<{ json: { authorization: string } }, EnrollTokenResponse, 201> };
  "/api/auth/github/callback": { $get: Route<{}, undefined, 303, "redirect"> };
  "/api/auth/github/start": { $post: Route<{ json: z.input<typeof GitHubLoginStartSchema> }, { url: string }> };
  "/api/auth/login/options": { $post: Route<{}, { challenge: string; rpId?: string }> };
  "/api/auth/login/verify": { $post: Route<{ json: z.input<typeof AuthenticationSchema> }, { ok: true }> };
  "/api/auth/logout": { $post: Route<{}, { ok: true }> };
  "/api/auth/logout-all": { $post: Route<{ json: { authorization: string } }, { ok: true }> };
  "/api/auth/me": { $get: Route<{}, AuthMe> };
  "/api/auth/passkeys": {
    $get: Route<
      {},
      { passkeys: { credentialId: string; label: string | null; createdAt: number; lastUsedAt: number | null }[] }
    >;
  };
  "/api/auth/passkeys/remove": { $post: Route<{ json: z.input<typeof RemovePasskeySchema> }, { ok: true }> };
  "/api/auth/reauthenticate/options": {
    $post: Route<{ json: z.input<typeof ReauthenticationOptionsSchema> }, { challenge: string; rpId?: string }>;
  };
  "/api/auth/reauthenticate/verify": {
    $post: Route<{ json: z.input<typeof AuthenticationSchema> }, { authorization: string }>;
  };
  "/api/auth/register/options": {
    $post: Route<
      { json: z.input<typeof RegisterOptionsSchema> },
      {
        challenge: string;
        rp: { name: string; id?: string };
        user: { id: string; name: string; displayName: string };
        pubKeyCredParams: { type: "public-key"; alg: number }[];
      }
    >;
  };
  "/api/auth/register/verify": { $post: Route<{ json: z.input<typeof RegistrationSchema> }, { ok: true }, 201> };
  "/api/compatibility": {
    $get: Route<
      {},
      {
        agents: {
          claude: { range: string; minimum: string; exclusiveMaximum: string };
          codex: { range: string; minimum: string; exclusiveMaximum: string };
          antigravity: { range: string; minimum: string; exclusiveMaximum: string };
        };
      }
    >;
  };
  "/api/fs/list": { $get: Route<{ query: { path?: string } }, FsListResponse> };
  "/api/health": {
    $get: Route<
      {},
      {
        build?: { version: string; sourceCommit: string; dirty: boolean };
        activeRoutineScripts: number;
        updateBlockingRoutineScripts: number;
        view?: "starting" | "ready" | "unavailable" | "stopped";
        updateAdmission?: number;
        pendingUpdateAdmissions?: boolean;
        ok: true;
        updateMaintenance: boolean;
        executionProtocol: number | undefined;
      }
    >;
  };
  "/api/model-catalog": {
    $get: Route<
      { query: { agent?: AgentKind; taskId?: string; accountId?: string } },
      {
        agent: AgentKind;
        source: ModelCatalogSource;
        fetchedAt: number | null;
        models: { efforts: { value: string; label: string }[]; value: string; label: string }[];
      }
    >;
  };
  "/api/pinky/results/:id/:job": {
    $get: Route<{ param: { id: string; job: string } }, { report: string | null }>;
  };
  "/api/pinky/activity/:id": {
    $get: Route<ByID, PinkyActivity>;
    $post: Route<
      {
        json:
          | { type: "policy"; review: boolean }
          | {
              type: "answer";
              id: string;
              answers: { question: string; selected: string[]; questionId?: string; notes?: string }[];
            }
          | { type: "permission"; id: string; allow: boolean }
          | { type: "guide"; id: string; messageId: string; text: string }
          | { type: "stop"; id: string };
      } & ByID,
      PinkyActivity
    >;
  };
  "/api/pinky/home": {
    $get: Route<{}, { task: TaskState | null }, ContentfulStatusCode>;
    $post: Route<
      { json: { agent: AgentKind; permission?: string; model?: string; effort?: string; accountId?: string } },
      TaskResponse,
      ContentfulStatusCode
    >;
  };
  "/api/pinky/language": {
    $get: Route<{}, { language: "en" | "ko" }>;
    $put: Route<{ json: { language: "en" | "ko" } }, { language: "en" | "ko" }>;
  };
  "/api/pinky/memory": {
    $get: Route<{}, PinkyMemoryState>;
    $post: Route<{ json: z.input<typeof PinkyMemoryActionSchema> }, PinkyMemoryState>;
  };
  "/api/pinky/preference": {
    $get: Route<{}, { enabled: boolean | null }>;
    $put: Route<
      {
        json:
          | {
              type: "enable";
              brain: "claude" | "codex" | "chat";
              home: { agent: AgentKind; permission?: string; model?: string; effort?: string; accountId?: string };
              migrate?: true;
            }
          | { type: "disable" }
          | { type: "brain"; brain: "claude" | "codex" | "chat" };
      },
      { enabled: boolean | null }
    >;
  };
  "/api/pinky/search": {
    $post: Route<
      { json: { query: string } },
      { messages: { room: string; ts: number; quote?: string; key: number; role: "user" | "assistant"; text: string }[] },
      ContentfulStatusCode
    >;
  };
  "/api/pinky/threads": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks"];
  "/api/pinky/threads/:id": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id"];
  "/api/pinky/threads/:id/account-limits": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/account-limits"];
  "/api/pinky/threads/:id/answer": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/answer"];
  "/api/pinky/threads/:id/approve": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/approve"];
  "/api/pinky/threads/:id/attachments/:attachmentId": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/attachments/:attachmentId"];
  "/api/pinky/threads/:id/cancel": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/cancel"];
  "/api/pinky/threads/:id/compact": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/compact"];
  "/api/pinky/threads/:id/file": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/file"];
  "/api/pinky/threads/:id/file-download": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/file-download"];
  "/api/pinky/threads/:id/file-info": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/file-info"];
  "/api/pinky/threads/:id/followup": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/followup"];
  "/api/pinky/threads/:id/handoff": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/handoff"];
  "/api/pinky/threads/:id/history": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history"];
  "/api/pinky/threads/:id/history/changes": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/changes"];
  "/api/pinky/threads/:id/history/content": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/content"];
  "/api/pinky/threads/:id/history/details": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/details"];
  "/api/pinky/threads/:id/history/items": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/items"];
  "/api/pinky/threads/:id/history/record-content": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/history/record-content"];
  "/api/pinky/threads/:id/history/records": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/records"];
  "/api/pinky/threads/:id/history/step-details": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/history/step-details"];
  "/api/pinky/threads/:id/history/steps": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/history/steps"];
  "/api/pinky/threads/:id/image": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/image"];
  "/api/pinky/threads/:id/messages": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/messages"];
  "/api/pinky/threads/:id/messages/:messageId": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/messages/:messageId"];
  "/api/pinky/threads/:id/messages/:messageId/receipt": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/messages/:messageId/receipt"];
  "/api/pinky/threads/:id/pin": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/pin"];
  "/api/pinky/threads/:id/pin-position": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/pin-position"];
  "/api/pinky/threads/:id/pinky-account": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/pinky-account"];
  "/api/pinky/threads/:id/pinky-reminder": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/pinky-reminder"];
  "/api/pinky/threads/:id/pinky-reminder-command": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/pinky-reminder-command"];
  "/api/pinky/threads/:id/queue/resume": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/queue/resume"];
  "/api/pinky/threads/:id/side-chat": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/side-chat"];
  "/api/pinky/threads/:id/side-chat/messages": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/:id/side-chat/messages"];
  "/api/pinky/threads/:id/side-chat/stop": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/side-chat/stop"];
  "/api/pinky/threads/:id/steer": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/steer"];
  "/api/pinky/threads/:id/stop": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/stop"];
  "/api/pinky/threads/:id/visualization": HttpRoutes<StatusCode, ContentfulStatusCode>["/api/tasks/:id/visualization"];
  "/api/pinky/threads/creation-receipts/:id": HttpRoutes<
    StatusCode,
    ContentfulStatusCode
  >["/api/tasks/creation-receipts/:id"];
  "/api/push/key": { $get: Route<{}, { publicKey: string }> };
  "/api/push/subscribe": {
    $post: Route<
      { json: { subscription: { endpoint: string; expirationTime?: number | null; keys?: Record<string, string> } } },
      { ok: true },
      201
    >;
  };
  "/api/push/unsubscribe": { $post: Route<{ json: { endpoint: string } }, { ok: true }> };
  "/api/repos": {
    $get: Route<{}, ReposResponse>;
    $post: Route<
      { json: { path: string; name?: string; defaultBaseRef?: string } },
      { repo: { id: string; name: string; path: string; vcs: "none" | "git"; defaultBaseRef: string; createdAt: number } },
      201
    >;
  };
  "/api/repos/:id": {
    $patch: Route<
      ByID & { json: { defaultBaseRef: string } },
      { repo: { id: string; name: string; path: string; vcs: "none" | "git"; defaultBaseRef: string; createdAt: number } }
    >;
    $delete: Route<
      ByID,
      { repo: { id: string; name: string; path: string; vcs: "none" | "git"; defaultBaseRef: string; createdAt: number } }
    >;
  };
  "/api/repos/discover": { $get: Route<{ query: { refresh?: "0" | "1" } }, DiscoverReposResponse> };
  "/api/repos/validate": { $get: Route<{ query: { path?: string } }, ValidateRepoPathResponse> };
  "/api/routines": {
    $get: Route<{}, RoutinesResponse>;
    $post: Route<{ json: z.input<typeof CreateRoutineSchema> }, RoutineResponse, 201>;
  };
  "/api/routines/:id": {
    $get: Route<ByID, RoutineResponse>;
    $patch: Route<ByID & { json: z.input<typeof UpdateRoutineSchema> }, RoutineResponse>;
    $delete: Route<ByID, RoutineResponse>;
  };
  "/api/routines/:id/run": { $post: Route<ByID, RoutineResponse> };
  "/api/routines/:id/runs": { $get: Route<ByID, RoutineRunsResponse> };
  "/api/routines/:id/stop": { $post: Route<ByID, RoutineResponse> };
  "/api/settings/accounts": {
    $get: Route<{}, TaskAccounts & { writable: boolean }>;
    $patch: Route<{ json: z.input<typeof TaskAccountChangeSchema> }, TaskAccounts & { writable: boolean }>;
  };
  "/api/settings/repos": {
    $get: Route<{}, { writable: boolean; repoRoots: string[]; defaults: string[]; source: "installation" | "saved" }>;
    $patch: Route<
      {
        json:
          | { action: "set"; paths: string[] }
          | { action: "add"; paths: string[] }
          | { action: "remove"; paths: string[] }
          | { action: "reset" };
      },
      { writable: boolean; repoRoots: string[]; defaults: string[]; source: "installation" | "saved" }
    >;
  };
  "/api/settings/telemetry": {
    $get: Route<{}, { available: boolean; enabled: boolean; pendingDisclosure: boolean; clientDeviceReporting?: true }>;
    $patch: Route<
      { json: { enabled: true; retentionDays: 180; clientDevices: true } | { enabled: false; retentionDays?: 180 } },
      { enabled: boolean; pendingDisclosure: boolean; available: boolean; clientDeviceReporting?: true }
    >;
  };
  "/api/settings/telemetry/client": {
    $post: Route<
      {
        json: {
          device: "phone" | "tablet" | "desktop" | "other";
          os: "other" | "android" | "ios" | "macos" | "windows" | "linux" | "chromeos";
          browser: "other" | "chrome" | "safari" | "edge" | "firefox" | "samsung" | "opera";
          browserMajor: number | "unknown";
          viewport: "under-640" | "640-1023" | "1024-plus";
        };
      },
      null,
      204,
      "body"
    >;
  };
  "/api/settings/updates": {
    $get: Route<{}, UpdateSettingsStatus>;
    $patch: Route<{ json: { channel: "stable" | "preview" } | { autoUpdate: boolean } }, UpdateSettingsStatus>;
    $post: Route<
      { json: { action: "check" | "migrate" | "visit" } | { action: "install"; version: string } },
      UpdateSettingsStatus
    >;
  };
  "/api/skills": {
    $get: Route<
      { query: { taskId?: string; repoId?: string; agent?: AgentKind; accountId?: string } },
      {
        skills: { description: string; id: string; name: string; source: string; pluginId?: string; path?: string }[];
        warning?: string;
      }
    >;
  };
  "/api/stream": {
    $get: Route<
      { query: { format?: "transcript"; taskChanges?: "1"; task?: string; snapshots?: "1"; details?: "summary" | "full" } },
      {},
      StatusCode,
      string
    >;
  };
  "/api/tasks": {
    $get: Route<
      {
        query: {
          status?:
            | "cancelled"
            | "failed"
            | "queued"
            | "running"
            | "awaiting_approval"
            | "awaiting_input"
            | "idle"
            | "archived";
        };
      },
      TasksResponse
    >;
    $post:
      | Route<{ json: z.input<typeof CreateTaskSchema> }, AdmissionReceipt, 202>
      | Route<{ json: z.input<typeof CreateTaskSchema> }, TaskResponse, 201>;
  };
  "/api/tasks/:id": {
    $get: Route<ByID, TaskResponse>;
    $patch: Route<ByID & { json: { title: string } }, TaskResponse>;
    $delete: Route<ByID, TaskResponse>;
  };
  "/api/tasks/:id/account-limits": { $get: Route<ByID, AccountLimits> };
  "/api/tasks/:id/answer": { $post: Route<ByID & { json: z.input<typeof AnswerSchema> }, TaskResponse> };
  "/api/tasks/:id/approve": { $post: Route<ByID & { json: z.input<typeof ApproveSchema> }, TaskResponse> };
  "/api/tasks/:id/attachments/:attachmentId": {
    $get:
      | Route<{ param: { id: string; attachmentId: string } }, null, 416, "body">
      | Route<{ param: { id: string; attachmentId: string } }, Uint8Array<ArrayBuffer>, 206, "body">
      | Route<{ param: { id: string; attachmentId: string } }, Uint8Array<ArrayBuffer>, 200, "body">;
  };
  "/api/tasks/:id/cancel": { $post: Route<ByID & { json: Record<string, never> }, TaskResponse> };
  "/api/tasks/:id/compact": {
    $post: Route<ByID & { json: { requestId: string; expectedRevision: number } }, TaskResponse, 202>;
  };
  "/api/tasks/:id/file": { $get: Route<ByID & { query: { path: string | string[] } }, { text: string }> };
  "/api/tasks/:id/file-download": {
    $get: Route<
      ByID & { query: { path: string | string[]; revision: string | string[]; message?: number } },
      ReadableStream<Uint8Array<ArrayBufferLike>>,
      200,
      "body"
    >;
  };
  "/api/tasks/:id/file-info": {
    $get: Route<
      ByID & { query: { path: string | string[]; message?: number } },
      { name: string; size: number; revision: string; pdf?: boolean; text?: string }
    >;
  };
  "/api/tasks/:id/followup": { $post: Route<ByID & { json: z.input<typeof FollowupSchema> }, TaskResponse, 202> };
  "/api/tasks/:id/handoff": { $post: Route<ByID, SessionHandoffResponse> };
  "/api/tasks/:id/history": {
    $get: Route<
      ByID & { query: { format?: "transcript"; before?: string; details?: "summary" | "full" } },
      TaskHistoryResponse
    >;
  };
  "/api/tasks/:id/history/changes": {
    $get: Route<
      ByID & {
        query: {
          after: string | string[];
          format?: "transcript";
          afterKey?: string;
          through?: string;
          details?: "summary" | "full";
        };
      },
      TaskHistoryChangesResponse
    >;
  };
  "/api/tasks/:id/history/content": {
    $get: Route<
      ByID & { query: { key: string | string[]; version: string | string[]; offset: string | string[]; member?: string } },
      { chunk: string; nextOffset: number | null; version: string }
    >;
  };
  "/api/tasks/:id/history/details": {
    $get: Route<ByID & { query: { from: string | string[]; through: string | string[] } }, TaskActivityDetailsResponse>;
  };
  "/api/tasks/:id/history/items": {
    $get: Route<ByID & { query: { key: string | string[]; after?: string } }, ConversationDetails>;
  };
  "/api/tasks/:id/history/record-content": {
    $get: Route<
      ByID & { query: { key: string | string[]; version: string | string[]; offset: string | string[]; member?: string } },
      { chunk: string; nextOffset: number | null; version: string }
    >;
  };
  "/api/tasks/:id/history/records": {
    $get: Route<
      ByID & { query: { before?: string } },
      {
        records: { key: number; kind: string; agent: AgentKind; ts: number; body?: string; version: string }[];
        before: number | null;
        cursor: number;
      }
    >;
  };
  "/api/tasks/:id/history/step-details": {
    $get: Route<ByID & { query: { key: string | string[]; step: string | string[]; after?: string } }, ConversationDetails>;
  };
  "/api/tasks/:id/history/steps": {
    $get: Route<
      ByID & { query: { key: string | string[]; after?: string } },
      {
        steps: { key: number; title: string; kind: TraceKind; state: TraceState; description?: string }[];
        nextAfter: number | null;
        cursor: number;
      }
    >;
  };
  "/api/tasks/:id/image": {
    $get: Route<ByID & { query: { path: string | string[]; message?: number } }, Uint8Array<ArrayBuffer>, 200, "body">;
  };
  "/api/tasks/:id/messages": {
    $post:
      | Route<ByID & { json: z.input<typeof SubmitMessageSchema> }, AdmissionReceipt, 202>
      | Route<ByID & { json: z.input<typeof SubmitMessageSchema> }, MessageQueue, 202>;
  };
  "/api/tasks/:id/messages/:messageId": {
    $post: Route<{ param: { id: string; messageId: string } } & { json: z.input<typeof MessageActionSchema> }, MessageQueue>;
  };
  "/api/tasks/:id/messages/:messageId/receipt": {
    $get:
      | Route<{ param: { id: string; messageId: string } }, AdmissionReceipt, 202>
      | Route<{ param: { id: string; messageId: string } }, MessageQueue>;
  };
  "/api/tasks/:id/pin": { $patch: Route<ByID & { json: { pinned: boolean } }, TaskResponse> };
  "/api/tasks/:id/pin-position": {
    $patch: Route<ByID & { json: { targetId: string; placement: "before" | "after" } }, TasksResponse>;
  };
  "/api/tasks/:id/pinky-account": {
    $put: Route<ByID & { json: { agent: AgentKind; accountId: string; previousAccountId: string } }, TaskResponse>;
  };
  "/api/tasks/:id/pinky-reminder": {
    $put: Route<ByID & { json: { at: number | null; endpoint?: string; replyToKey?: number } }, TaskResponse>;
  };
  "/api/tasks/:id/pinky-reminder-command": {
    $put: Route<
      ByID & {
        json: {
          clientMessageId: string;
          text: string;
          topic: string;
          at: number;
          locale: "en" | "ko";
          timeZone: string;
          endpoint?: string;
          replyToKey?: number;
        };
      },
      TaskResponse
    >;
  };
  "/api/tasks/:id/queue/resume": { $post: Route<ByID & { json: Record<string, never> }, MessageQueue> };
  "/api/tasks/:id/side-chat": {
    $get: Route<
      ByID,
      {
        sideChat: {
          id: string;
          status: "starting" | "running" | "idle" | "ended";
          messages: { id: string; role: "user" | "assistant"; text: string }[];
          revision: number;
          completed: number;
          error?: string;
        } | null;
      }
    >;
    $post: Route<
      ByID & { json: Record<string, never> },
      {
        sideChat: {
          id: string;
          status: "starting" | "running" | "idle" | "ended";
          messages: { id: string; role: "user" | "assistant"; text: string }[];
          revision: number;
          completed: number;
          error?: string;
        };
      }
    >;
    $delete: Route<
      ByID & { json: { sessionId: string } },
      {
        sideChat: {
          id: string;
          status: "starting" | "running" | "idle" | "ended";
          messages: { id: string; role: "user" | "assistant"; text: string }[];
          revision: number;
          completed: number;
          error?: string;
        };
      }
    >;
  };
  "/api/tasks/:id/side-chat/messages": {
    $post: Route<
      ByID & { json: { sessionId: string; messageId: string; text: string } },
      {
        sideChat: {
          id: string;
          status: "starting" | "running" | "idle" | "ended";
          messages: { id: string; role: "user" | "assistant"; text: string }[];
          revision: number;
          completed: number;
          error?: string;
        };
      }
    >;
  };
  "/api/tasks/:id/side-chat/stop": {
    $post: Route<
      ByID & { json: { sessionId: string } },
      {
        sideChat: {
          id: string;
          status: "starting" | "running" | "idle" | "ended";
          messages: { id: string; role: "user" | "assistant"; text: string }[];
          revision: number;
          completed: number;
          error?: string;
        };
      }
    >;
  };
  "/api/tasks/:id/steer": { $post: Route<ByID & { json: z.input<typeof SteerSchema> }, SteerResponse> };
  "/api/tasks/:id/stop": { $post: Route<ByID & { json: { expectedRunId?: string | null } }, TaskResponse> };
  "/api/tasks/:id/visualization": {
    $get: Route<ByID & { query: { path: string | string[]; message?: number } }, Uint8Array<ArrayBuffer>, 200, "body">;
  };
  "/api/tasks/creation-receipts/:id": { $get: Route<ByID, AdmissionReceipt, 202> | Route<ByID, TaskResponse> };
  "/api/terminals": {
    $get: Route<
      { query: { taskId?: string; repoId?: string } },
      { terminals: TerminalSession[]; capabilities: TerminalCapabilities }
    >;
    $post: Route<{ json: CreateTerminalRequest }, { terminal: TerminalSession }, 201>;
  };
  "/api/terminals/:id": {
    $get: Route<ByID, { terminal: TerminalSession }>;
    $patch: Route<ByID & { json: { title: string } }, { terminal: TerminalSession }>;
  };
  "/api/terminals/:id/attach-ticket": { $post: Route<ByID, { ticket: string; protocol: number }> };
  "/api/terminals/:id/terminate": { $post: Route<ByID, { terminal: TerminalSession }> };
  "/api/usage": { $get: Route<{}, UsageResponse> };
  "/api/voice": {
    $post: Route<
      {
        json: {
          context: { taskId?: string; repoId?: string; agent?: AgentKind; accountId?: string; voiceAccountId?: string };
          sdp: string;
        };
      },
      { id: string; sdp: string }
    >;
  };
  "/api/voice/:id": {
    $delete: Route<
      ByID & {
        json: {
          timings?: {
            outcome: "completed" | "cancelled" | "failed";
            audioContextResumeMs?: number;
            microphoneRequestMs?: number;
            localOfferMs?: number;
            serverRequestMs?: number;
            remoteDescriptionMs?: number;
            tapToReadyMs?: number;
            tapToFirstTranscriptMs?: number;
            voiceToFirstTranscriptMs?: number;
          };
        };
      },
      { ok: true }
    >;
  };
  "/api/voice/:id/heartbeat": { $post: Route<ByID, { ok: true }> };
};

// The Go gateway handles a validated subset of GETs. An unknown or
// noncanonical request must go through the full application adapter.
type GetPath = { [P in keyof HttpRoutes]: "$get" extends keyof HttpRoutes[P] ? P : never }[keyof HttpRoutes];
export const gatewayReads = {
  stream: "/api/stream",
  tasks: "/api/tasks",
  task: "/api/tasks/:id",
  history: "/api/tasks/:id/history",
  changes: "/api/tasks/:id/history/changes",
  steps: "/api/tasks/:id/history/steps",
  details: "/api/tasks/:id/history/details",
  usage: "/api/usage",
  routines: "/api/routines",
  routine: "/api/routines/:id",
  runs: "/api/routines/:id/runs",
} as const satisfies Record<string, GetPath>;
