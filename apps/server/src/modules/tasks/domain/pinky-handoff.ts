import { visibleWorkerText, legacyPinkyCaption, payload, readPinkyReply, type PinkyResult, type ConversationItem } from "@palmagent/shared";

interface VisibleMessage { jobId?: string; deferred?: boolean; key: number; role: "assistant" | "user"; text: string; replyTo?: unknown }

/** Keep the visible relationship even when the quoted message has fallen out of the bounded history. */
export function pinkyReferenceMessages(messages: VisibleMessage[], lookup?: (job: string | number) => PinkyResult | undefined) {
  const known = new Set(messages.map(message => message.key));
  // Spend the result budget newest first. Older records remain addressable.
  const results = new Map<number, { jobId: string; text: string; omitted: boolean }>();
  let remaining = 24_000;
  for (const { jobId, key, deferred } of [...messages].reverse()) {
    if (!jobId && !deferred) continue;
    const record = lookup?.(jobId ?? key);
    if (!record) continue;
    const required = record.required;
    const size = Math.min(required.length, Math.max(0, remaining));
    results.set(key, { jobId: record.jobId, text: required.slice(0, size),
      omitted: size < required.length || !!record.details.length });
    remaining -= size;
  }
  return messages.map(({ key, role, text, replyTo, jobId }) => {
    const result = results.get(key);
    const line = result ? { key, role, ...result } : jobId
      ? { key, role, jobId, text: text.slice(0, 1600), omitted: true } : { key, role, text: text.slice(-1600) };
    const source = readPinkyReply(replyTo);
    if (!source) return line;
    const quote = known.has(source.key) ? { key: source.key } : { ...source, text: source.text.slice(0, 480) };
    known.add(source.key);
    return { ...line, replyTo: quote };
  });
}

export function recentPinkyChat(history: ConversationItem[] | undefined, legacy: boolean, lookup?: (job: string | number) => PinkyResult | undefined) {
  const visible = history?.flatMap<VisibleMessage>(row => {
    if (row.type !== "message") return [];
    const item = row.item;
    if (item.kind === "assistant_text" && item.phase !== "progress")
      return [{ key: item.key, role: "assistant", text: visibleWorkerText(item.messageId, item.text), replyTo: item.replyTo,
        deferred: !!row.content, jobId: item.messageId?.startsWith("pinky-note:worker:") ? item.messageId.slice("pinky-note:worker:".length) : undefined }];
    if (item.kind !== "status") return [];
    const p = payload(item);
    if (!["dispatch", "followup", "steer"].includes(String(p.subtype)) || typeof p.text !== "string") return [];
    const text = p.subtype === "dispatch" && legacy ? legacyPinkyCaption(p.text) : p.text;
    return [{ key: item.key, role: "user", text, replyTo: p.replyTo }];
  }).slice(-12);
  return visible && pinkyReferenceMessages(visible, lookup);
}
