import { SelectedSkillsSchema } from "./skills.js";
import { z } from "zod";
import { PinkyDeviceSchema, InputAttachmentSchema } from "./requests.js";

type MessageAttachment = { file?: unknown; video?: unknown };

// Providers accept a text instruction even when the message consists only of structured input.
export function agentMessageText(text: string, attachments?: readonly MessageAttachment[], skills?: readonly unknown[]): string {
  if (text) return text;
  if (skills?.length) return "Use the selected skill.";
  if (!attachments?.length) return "";
  if (attachments.some(item => item.file)) return "See the attached file(s).";
  if (attachments.some(item => item.video)) return "See the attached media.";
  return "See the attached image(s).";
}

type MessageContent = { text: string; authoredText?: boolean; imageOnly?: boolean; skills?: readonly unknown[];
  attachments?: readonly MessageAttachment[]; images?: readonly MessageAttachment[] };

export function messageCaption(message: MessageContent): string {
  if (message.authoredText) return message.text;
  const attachments = message.attachments?.length ? message.attachments : message.images;
  // Older clients sent provider instructions in the text field, alongside the selection.
  if (message.imageOnly) return "";
  if ((message.skills?.length || attachments?.some(item => item.file || item.video))
    && message.text === agentMessageText("", attachments, message.skills)) return "";
  return message.text;
}

function hasMessageContent(message: MessageContent): boolean {
  return !!(message.text || message.skills?.length || message.images?.length);
}

const messageFields = {
  text: z.string().trim().max(100_000),
  authoredText: z.literal(true).optional(),
  imageOnly: z.literal(true).optional(),
  skills: SelectedSkillsSchema,
  images: z.array(InputAttachmentSchema).optional(),
};

export const MessageSettingsSchema = z.object({ model: z.string().optional(), effort: z.string().optional(), permission: z.string().optional() });
export const SubmitMessageSchema = z.object({
  clientMessageId: z.string().uuid(), mode: z.enum(["send", "queue"]),
  ...messageFields, pinkyDevice: PinkyDeviceSchema.optional(),
  replyToKey: z.number().int().positive().optional(),
  expectedAccountId: z.string().min(1).optional(), expectedRunId: z.string().nullable(), settings: MessageSettingsSchema.optional(),
}).refine(hasMessageContent, "Enter a message or select a skill or attachment.");
export const MessageActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), version: z.number().int(), token: z.string().uuid() }),
  z.object({ action: z.literal("renew"), token: z.string().uuid() }),
  z.object({ action: z.literal("save"), token: z.string().uuid(), version: z.number().int(), ...messageFields }),
  z.object({ action: z.literal("release"), token: z.string().uuid() }),
  z.object({ action: z.literal("delete"), version: z.number().int() }),
  z.object({ action: z.literal("send"), version: z.number().int(), expectedRunId: z.string().nullable() }),
]).refine(action => action.action !== "save" || hasMessageContent(action), "Enter a message or select a skill or attachment.");
export type SubmitMessage = z.infer<typeof SubmitMessageSchema>;
export type MessageAction = z.infer<typeof MessageActionSchema>;
export type MessageSettings = z.infer<typeof MessageSettingsSchema>;
export interface PendingMessage {
  replyTo?: import("./pinky-reply.js").PinkyReplyTarget;
  id: string;
  version: number;
  mode: "send" | "queue";
  text: string;
  authoredText?: true;
  imageOnly?: true;
  skills?: import("./skills.js").SkillSelection[];
  images?: z.infer<typeof InputAttachmentSchema>[]; // unsent drafts and legacy queue entries
  attachments?: import("./attachments.js").Attachment[];
  settings?: MessageSettings;
  status: "queued" | "sending" | "delivered" | "rejected" | "unknown" | "cancelled";
  runId?: string;
  error?: string;
  editingUntil?: number;
}
export interface MessageQueue {
  compaction?: import("./compaction.js").ContextCompaction;
  revision: number;
  paused: boolean;
  runId: string | null;
  messages: PendingMessage[];
}
