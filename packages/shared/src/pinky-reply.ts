import type { LogItem } from "./conversation.js";
import { legacyPinkyCaption } from "./pinky-caption.js";

export interface PinkyReplyTarget { key: number; role: "user" | "assistant"; text: string }

export interface PinkyMessageMatch extends PinkyReplyTarget {
  room: string;
  ts: number;
  quote?: string;
}

// Old diagnostic replies put the rejected envelope in a fenced block.
// Preserve the notice without quoting or rendering that block again.
export function visibleWorkerText(messageId: string | undefined, text: string) {
  if (!messageId?.startsWith("pinky-note:worker:") || !/"pinkyReport"\s*:/.test(text)) return text;
  const fence = text.search(/\n`{3,}\s*\n\s*[{]/);
  return fence > 0 ? text.slice(0, fence).trimEnd() : "Unconfirmed";
}

/** Only a visible chat message can be quoted. Never carry event or attachment payloads. */
export function pinkyReplyTarget(item: LogItem, legacy = false): PinkyReplyTarget | undefined {
  if (item.key <= 0) return;
  if (item.kind === "assistant_text" && item.text.trim())
    return { key: item.key, role: "assistant", text: visibleWorkerText(item.messageId, item.text).trim().slice(0, 2000) };
  if (item.kind !== "status") return;
  const p = item.event.payload as Record<string, unknown> | null;
  if (!p) return;
  if (!["dispatch", "followup", "steer"].includes(String(p.subtype))) return;
  const caption = typeof p.text === "string" ? p.text.trim() : "";
  const text = legacy && p.subtype === "dispatch" ? legacyPinkyCaption(caption) : caption;
  const label = text || (Array.isArray(p.attachments) && p.attachments.length ? "Attachment" : Array.isArray(p.skills) && p.skills.length ? "Selected skill" : "");
  if (label) return { key: item.key, role: "user", text: label.slice(0, 2000) };
}

export function readPinkyReply(value: unknown): PinkyReplyTarget | undefined {
  if (!value || typeof value !== "object" || !("key" in value) || typeof value.key !== "number" ||
      !Number.isSafeInteger(value.key) || value.key < 1 || !("role" in value) ||
      value.role !== "user" && value.role !== "assistant" || !("text" in value) || typeof value.text !== "string") return;
  return { key: value.key, role: value.role, text: value.text.slice(0, 2000) };
}
