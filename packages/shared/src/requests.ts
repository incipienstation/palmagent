import { AGENT_KINDS } from "./events.js";
import { PINKY_WORKSPACE_ID, TASK_STATUSES } from "./task.js";
import { ROUTINE_POLICY } from "./routine-policy.js";
import { IMAGE_MEDIA_TYPES, FileMetadataSchema, ImageDimensionSchema, INPUT_VIDEO_POLICY } from "./attachments.js";
import { SelectedSkillsSchema } from "./skills.js";
import { z } from "zod";
export { UpdateSettingsChangeSchema } from "./updates.js";
export { RepoRootsSchema, RepoSettingsChangeSchema } from "./settings.js";

// Runtime input contracts. Unknown fields are discarded; optional settings keep
// omission distinct from an empty string (which resets a task's override).
const agent = z.enum(AGENT_KINDS);
const text = z.string();
const required = text.min(1);
export const ModelCatalogQuerySchema = z.object({ agent: agent.optional(), taskId: required.optional(), accountId: required.optional() });
const settings = { permission: text.optional(), model: text.optional(), effort: text.optional() };
const imageDimension = ImageDimensionSchema;
export const ImageAttachmentSchema = z.object({ mediaType: text, data: text,
  width: imageDimension.optional(), height: imageDimension.optional() })
  .refine(({ width, height }) => (width === undefined) === (height === undefined));
export const InputAttachmentSchema = z.object({ mediaType: text, data: text,
  file: FileMetadataSchema.optional(),
  width: imageDimension.optional(), height: imageDimension.optional(),
  video: z.object({ duration: z.number().finite().positive(),
    frames: z.array(z.object({ timestamp: z.number().finite().nonnegative(), image: ImageAttachmentSchema })).min(1).max(INPUT_VIDEO_POLICY.maxFrames),
  }).optional(),
}).refine(({ width, height }) => (width === undefined) === (height === undefined));
const images = z.array(InputAttachmentSchema).optional(); // decoded limits remain in the service
export const CreateRepoSchema = z.object({ path: required, name: text.optional(), defaultBaseRef: text.optional() });
export const UpdateRepoSchema = z.object({ defaultBaseRef: text.trim().min(1).max(255) });
const pinkyLanguage = z.enum(["en", "ko"]);
export type PinkyLanguage = z.infer<typeof pinkyLanguage>;
const memoryId = z.number().int().positive();
const memoryText = text.trim().min(1).max(200).regex(/^[^\r\n]+$/);
export const PinkyNoteSchema = z.strictObject({
  kind: z.enum(["preference", "decision", "knowledge", "commitment"]),
  space: text.trim().min(1).max(255).nullable(),
  topic: memoryText.max(64), text: memoryText,
});
export type PinkyNote = z.infer<typeof PinkyNoteSchema>;
export type PinkyMemory = PinkyNote & { id: number; source: "chat" | "worker"; updatedAt: number };
export const PinkyRememberSchema = z.strictObject({
  requestKey: memoryId, callId: required.max(512),
  evidence: text.trim().min(1).max(500), replace: z.array(memoryId).max(48),
  note: PinkyNoteSchema.nullable(),
}).refine(input => input.note || input.replace.length);
export type PinkyRemember = z.infer<typeof PinkyRememberSchema>;
export const PinkyMemoryActionSchema = z.strictObject({ type: z.literal("forget"), id: memoryId });
export type PinkyMemoryAction = z.infer<typeof PinkyMemoryActionSchema>;
export interface PinkyMemoryState {
  /** Reflects the installation's Pinky switch. */
  readonly enabled: boolean;
  notes: PinkyMemory[];
}
export const PinkySearchSchema = z.object({ query: z.string().trim().min(1).max(160) });
export const PinkyBackgroundSchema = z.object({
  message: text.trim().min(1).max(1200).describe("Your brief acknowledgment describing the actual work and when you will follow up"),
});
export type PinkyBackground = z.infer<typeof PinkyBackgroundSchema>;
export const PinkyRememberLanguageSchema = z.object({
  requestKey: z.number().int().positive(),
  language: z.string().max(35).regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i)
    .refine(tag => { try { return !!Intl.getCanonicalLocales(tag)[0]; } catch { return false; } })
    .nullable().describe("Preferred reply language as a BCP 47 tag, or null to forget the preference"),
  evidence: z.string().trim().min(1).max(500).describe("Exact words in the current user message requesting this general preference or reset"),
});
export type PinkyRememberLanguage = z.infer<typeof PinkyRememberLanguageSchema>;
export const PinkyLanguageSettingsSchema = z.object({ language: pinkyLanguage });
const pinkyReminderTime = z.number().int().positive().max(8_640_000_000_000_000);
const timeZone = text.min(1).max(100).refine(zone => {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; }
  catch { return false; }
}, "Choose a valid time zone.");
const pinkyBrain = z.enum(["chat", "codex", "claude"]);
export const PinkyDeviceSchema = z.object({ brain: pinkyBrain.optional(), timeZone, endpoint: text.max(4096).optional() });
export type PinkyDevice = z.infer<typeof PinkyDeviceSchema>;
export const PinkyScheduleSchema = z.object({
  requestKey: z.number().int().positive().describe("Request key supplied with the user's current Pinky message"),
  when: z.iso.datetime({ offset: true }).describe("Future ISO 8601 date and time with numeric UTC offset or Z"),
  topic: text.trim().min(1).max(2000).describe("Message to deliver to the user at the scheduled time"),
  timeZone: timeZone.optional().describe("IANA time zone if the user requested a zone different from the device"),
});
export type PinkySchedule = z.infer<typeof PinkyScheduleSchema>;
export const PinkyReminderCommandSchema = z.object({
  clientMessageId: z.string().uuid(), text: text.trim().min(1).max(2000), topic: text.trim().min(1).max(2000),
  at: pinkyReminderTime, locale: pinkyLanguage,
  timeZone, endpoint: text.max(4096).optional(), replyToKey: z.number().int().positive().optional(),
});
export type PinkyReminderCommandRequest = z.infer<typeof PinkyReminderCommandSchema>;
const createConversation = z.object({
  pinkyDevice: PinkyDeviceSchema.optional(),
  pinkyReminder: PinkyReminderCommandSchema.omit({ clientMessageId: true, text: true, replyToKey: true }).optional(),
  repoId: required.optional(), agent, accountId: required.optional(), prompt: text, authoredText: z.literal(true).optional(), imageOnly: z.literal(true).optional(), skills: SelectedSkillsSchema, ...settings, title: text.optional(), images,
  origin: z.literal("pinky").optional(),
  clientRequestId: z.string().uuid().optional(), // stable across creation retries
  isolate: z.boolean().optional(), // false/omitted runs in place; ignored for plain folders
});
export const PinkyHomeSchema = z.object({ agent, accountId: required.optional(), ...settings });
export type PinkyHomeRequest = z.infer<typeof PinkyHomeSchema>;
export const CreatePinkyThreadSchema = createConversation.extend({ origin: z.literal("pinky").default("pinky") })
  .transform(input => ({ ...input, repoId: input.repoId ?? PINKY_WORKSPACE_ID }));
export const CreateTaskSchema = createConversation.refine(input => input.repoId || input.origin === "pinky", { path: ["repoId"] })
  .transform(input => ({ ...input, repoId: input.repoId ?? PINKY_WORKSPACE_ID }));
export const FollowupSchema = z.object({ prompt: text, images, ...settings });
export const PinkyAccountSchema = z.object({ agent, accountId: required, previousAccountId: required });
export type PinkyAccountRequest = z.infer<typeof PinkyAccountSchema>;
export const PinkyPreferenceChangeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("enable"), brain: pinkyBrain, home: PinkyHomeSchema, migrate: z.literal(true).optional() }),
  z.strictObject({ type: z.literal("disable") }),
  z.strictObject({ type: z.literal("brain"), brain: pinkyBrain }),
]);
export type PinkyPreferenceChange = z.infer<typeof PinkyPreferenceChangeSchema>;
export interface PinkyPreference { enabled: boolean | null }
export const PinkyReminderSchema = z.object({
  at: pinkyReminderTime.nullable(), endpoint: z.string().max(4096).optional(),
  replyToKey: z.number().int().positive().optional(),
});
export const PinTaskSchema = z.object({ pinned: z.boolean() });
export const MoveTaskPinSchema = z.object({ targetId: required, placement: z.enum(["before", "after"]) });
export const RenameTaskSchema = z.object({ title: text.trim().min(1, "Enter a session name.").max(200, "Use 200 characters or fewer.").regex(/^[^\r\n]*$/, "Use a single line for the session name.") });
export const SteerSchema = z.object({ text, images, ...settings });
export const ApproveSchema = z.object({ decision: z.enum(["approve", "deny"]), scope: text.optional(), requestId: z.string().nullable().optional() });
export const QuestionAnswerSchema = z.object({ questionId: required.optional(), question: text, selected: z.array(text), notes: text.optional() });
export const AnswerSchema = z.object({ requestId: required, answers: z.array(QuestionAnswerSchema), response: text.optional() });
// Omitted preset means custom cron; friendly presets compile in the service.
// Omitted hour/dayOfWeek keep the existing 09:00/Monday defaults.
const cadence = {
  preset: z.enum(["hourly", "daily", "weekly", "weekdays", "manual", "custom"]).optional(),
  schedule: text.optional(), hour: z.number().int().min(0).max(23).optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
};
export const RoutineScriptSchema = z.object({
  command: text.trim().min(1).max(ROUTINE_POLICY.maxCommandLength),
  timeoutSeconds: z.number().int().min(1).max(ROUTINE_POLICY.maxTimeoutSeconds).optional(),
});
export const CreateRoutineSchema = z.object({ repoId: required, agent: agent.optional(), prompt: required.optional(),
  kind: z.enum(["agent", "script"]).optional(), script: RoutineScriptSchema.optional(),
  ...cadence, ...settings, title: text.optional(), enabled: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.kind === "script") {
    if (!value.script) ctx.addIssue({ code: "custom", path: ["script"], message: "script is required" });
    if ([value.agent, value.prompt, value.permission, value.model, value.effort].some(field => field !== undefined)) {
      ctx.addIssue({ code: "custom", message: "script routines do not accept agent settings" });
    }
  } else {
    if (!value.agent || !value.prompt?.trim()) ctx.addIssue({ code: "custom", message: "agent and prompt are required" });
    if (value.script) ctx.addIssue({ code: "custom", path: ["script"], message: "script requires kind script" });
  }
});
export const UpdateRoutineSchema = z.object({ script: RoutineScriptSchema.optional(), prompt: required.optional(), ...cadence, ...settings, title: text.optional(), enabled: z.boolean().optional() });
export const PushSubscriptionSchema = z.object({ endpoint: required, expirationTime: z.number().nullable().optional(), keys: z.record(z.string(), text).optional() });
export const PushSubscribeSchema = z.object({ subscription: PushSubscriptionSchema });
export const PushUnsubscribeSchema = z.object({ endpoint: required });
export const DispatchSessionSchema = z.object({ agent, sessionId: required, cwd: required, home: required, waitPid: z.number().int().positive(), fullSync: z.boolean().optional() });
export const TaskStatusSchema = z.enum(TASK_STATUSES);
export const TaskQuerySchema = z.object({ status: TaskStatusSchema.optional() });
// Omitting `before` requests the latest page. Supplying it walks backwards
// through the durable transcript without mixing live stream events into history.
const historyCursor = z.string().regex(/^\d+$/).refine((value) => {
  const cursor = Number(value);
  return Number.isSafeInteger(cursor) && cursor >= 1;
});
const eventCursor = z.string().regex(/^\d+$/).refine((value) => {
  const cursor = Number(value);
  return Number.isSafeInteger(cursor) && cursor >= 0;
});
export const HistoryQuerySchema = z.object({ format: z.literal("transcript").optional(), before: historyCursor.optional(), details: z.enum(["summary", "full"]).optional() });
export const HistoryChangesQuerySchema = z.object({
  format: z.literal("transcript").optional(), afterKey: eventCursor.optional(),
  after: eventCursor,
  through: eventCursor.optional(),
  details: z.enum(["summary", "full"]).optional(),
});
export const ConversationDetailsQuerySchema = z.object({ key: historyCursor, after: eventCursor.optional() });
export const ConversationStepDetailsQuerySchema = ConversationDetailsQuerySchema.extend({ step: historyCursor });
export const ExecutionRecordsQuerySchema = z.object({ before: historyCursor.optional() });
export const ConversationContentQuerySchema = z.object({ key: historyCursor, version: z.string().regex(/^[a-f0-9]{64}$/), offset: eventCursor, member: historyCursor.optional() });
export const ActivityDetailsQuerySchema = z.object({ from: historyCursor, through: historyCursor });
export const TaskPreviewQuerySchema = z.object({ path: text.min(1).max(4096).regex(/^[^\u0000-\u001f\u007f]*$/) });
export const TaskReplyPreviewQuerySchema = TaskPreviewQuerySchema.extend({ message: z.coerce.number().int().positive().optional() });
export const TaskFileDownloadQuerySchema = TaskReplyPreviewQuerySchema.extend({ revision: z.string().regex(/^[a-f0-9]{64}$/) });
export const DeliveredImageSchema = z.object({
  path: TaskPreviewQuerySchema.shape.path.startsWith("/"),
  image: z.object({ mediaType: z.enum(IMAGE_MEDIA_TYPES), data: required }),
});
export type DeliveredImage = z.infer<typeof DeliveredImageSchema>;
export const StreamQuerySchema = z.object({
  format: z.literal("transcript").optional(),
  taskChanges: z.literal("1").optional(), task: text.optional(), snapshots: z.literal("1").optional(), details: z.enum(["summary", "full"]).optional(),
});
export const PathQuerySchema = z.object({ path: text.optional() });
export const DiscoverQuerySchema = z.object({ refresh: z.enum(["0", "1"]).optional() });
export const IdParamsSchema = z.object({ id: required });
export const MessageParamsSchema = IdParamsSchema.extend({ messageId: required });
export const StopTaskSchema = z.object({ expectedRunId: z.string().min(1).nullable().optional() });
export const EmptyBodySchema = z.object({});
export const DeviceActionSchema = z.union([
  z.literal("revoke-others"),
  z.templateLiteral(["revoke-device:", z.string().regex(/^[a-f0-9]{64}$/)]),
]);
export type DeviceAction = z.infer<typeof DeviceActionSchema>;
export interface SignedInDevice {
  id: string;
  label: string;
  current: boolean;
  createdAt: number;
  lastActiveAt: number | null;
}
export const AuthActionSchema = z.union([z.enum(["enroll", "revoke-sessions", "remove-passkey"]), DeviceActionSchema]);
export type AuthAction = z.infer<typeof AuthActionSchema>;
export const ReauthenticationOptionsSchema = z.object({ action: AuthActionSchema });
export const AuthorizationSchema = z.object({ authorization: required });
export const RevokeDevicesSchema = AuthorizationSchema.extend({ action: DeviceActionSchema });
export const RemovePasskeySchema = AuthorizationSchema.extend({ credentialId: required });
export const GitHubLoginStartSchema = z.object({
  setupKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  returnHash: z.string().max(2048).regex(/^#\/[^\r\n]*$/).optional(),
});
export const RegisterOptionsSchema = z.object({ token: text.optional(), authorization: text.optional() });

// WebAuthn owns cryptographic/semantic verification. These schemas only ensure
// the library receives structurally valid JSON, preserving extension fields.
const credential = {
  id: required, rawId: required, type: z.literal("public-key"),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
  clientExtensionResults: z.object({}).passthrough(),
};
export const AuthenticationSchema = z.object({ ...credential, response: z.object({
  clientDataJSON: required, authenticatorData: required, signature: required, userHandle: text.optional(),
}) });
export const RegistrationSchema = z.object({ response: z.object({ ...credential, response: z.object({
  clientDataJSON: required, attestationObject: required,
  transports: z.array(z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"])).optional(),
  publicKeyAlgorithm: z.number().optional(), publicKey: text.optional(), authenticatorData: text.optional(),
}) }), label: text.optional() });

export type UpdateRepoRequest = z.infer<typeof UpdateRepoSchema>;
export type CreateRepoRequest = z.infer<typeof CreateRepoSchema>;
export type InputAttachment = z.infer<typeof InputAttachmentSchema>;
export type ImageAttachment = z.infer<typeof ImageAttachmentSchema>;
export type CreateTaskRequest = z.infer<typeof CreateTaskSchema>;
export type FollowupRequest = z.infer<typeof FollowupSchema>;
export type RenameTaskRequest = z.infer<typeof RenameTaskSchema>;
export type SteerRequest = z.infer<typeof SteerSchema>;
export type ApproveRequest = z.infer<typeof ApproveSchema>;
export type QuestionAnswer = z.infer<typeof QuestionAnswerSchema>;
export type AnswerRequest = z.infer<typeof AnswerSchema>;
export type CreateRoutineRequest = z.infer<typeof CreateRoutineSchema>;
export type UpdateRoutineRequest = z.infer<typeof UpdateRoutineSchema>;
export type PushSubscriptionJson = z.infer<typeof PushSubscriptionSchema>;
export type PushSubscribeRequest = z.infer<typeof PushSubscribeSchema>;
export type PushUnsubscribeRequest = z.infer<typeof PushUnsubscribeSchema>;
export type DispatchSessionRequest = z.infer<typeof DispatchSessionSchema>;

// Only an explicit response to the named request may authorize a worker action.
export const PinkyActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("policy"), review: z.boolean() }),
  z.object({ type: z.literal("answer"), id: required, answers: z.array(QuestionAnswerSchema) }),
  z.object({ type: z.literal("permission"), id: required, allow: z.boolean() }),
  z.object({ type: z.literal("guide"), id: required, messageId: z.string().uuid(), text: text.trim().min(1).max(16000) }),
  z.object({ type: z.literal("stop"), id: required }),
]);
export type PinkyAction = z.infer<typeof PinkyActionSchema>;
// A chat receipt never retains a worker's tool input or assignment.
export const PinkyChoiceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), options: z.array(z.string()), selected: z.array(z.string()) }),
  z.object({ kind: z.literal("review"), allow: z.boolean() }),
  z.object({ kind: z.literal("permission"), allow: z.boolean(), turn: z.boolean() }),
]);
export type PinkyChoice = z.infer<typeof PinkyChoiceSchema>;
export type PinkyPrompt = { id: string } & (
  | { kind: "question"; questions: import("./events.js").AskQuestion[] }
  | { kind: "permission"; tool: string; reason?: string; details?: string }
  | { kind: "review"; assignment: string; agent: string; permission?: string }
);
export interface PinkyDelivery {
  kind: "guide" | "answer" | "permission" | "stop";
  state: "queued" | "sending" | "accepted" | "retry" | "confirmed" | "failed" | "unconfirmed";
  attempts: number;
  reason?: "rejected" | "inactive" | "uncertain" | "unavailable";
}
export interface PinkyResult {
  jobId: string;
  execution: "succeeded" | "failed" | "unknown" | "declined";
  outcome: NonNullable<PinkyWork["outcome"]>;
  quality: "valid" | "repaired" | "partial" | "invalid" | "legacy" | "missing";
  version: number | null;
  issues: string[];
  delivery: "pending" | "delivered" | "skipped";
  messageId?: string;
  messageKey?: number;
  result: string;
  unfinished: string[];
  warnings: string[];
  rollback: string[];
  links: string[];
  details: string[];
  required: string;
  original: string;
  legacy: boolean;
  essentials: string;
}
export interface PinkyWork {
  hasResult?: boolean;
  deliveries?: PinkyDelivery[];
  operation?: import("./pinky-operation.js").PinkyOperation;
  id: string;
  request: string;
  state: "review" | "queued" | "running" | "report" | "done";
  outcome: "completed" | "incomplete" | "failed" | "unconfirmed" | null;
  summary: string | null;
  prompts: PinkyPrompt[];
}
export interface PinkyActivity {
  earlierDecisionRoom?: string;
  review: boolean;
  jobs: PinkyWork[];
  foreground?: { runId: string; operation: import("./pinky-operation.js").PinkyOperation };
}
