import { pinkyReplyTarget, readPinkyReply, type ConversationContentRef, type PinkyReplyTarget, type TranscriptRow } from "@palmagent/shared";

type MessageRow = Extract<TranscriptRow, { type: "message" }> & { content?: ConversationContentRef };
export interface PinkyReplyBranch {
  root: PinkyReplyTarget;
  rows: MessageRow[];
  delivered: Set<string>;
}

// History pages are contiguous and chronological. If the root precedes the
// oldest loaded page, its saved quote identifies which ancestor is missing.
export function pinkyReplyBranches(rows: TranscriptRow[], legacy: boolean) {
  const branches = new Map<number, PinkyReplyBranch>();
  for (const row of rows) {
    if (row.type !== "message") continue;
    const target = pinkyReplyTarget(row.item, legacy);
    if (!target) continue;
    const item = row.item;
    const payload = item.kind === "status" ? item.event.payload as Record<string, unknown> : undefined;
    const parent = item.kind === "assistant_text" ? item.replyTo : readPinkyReply(payload?.replyTo);
    // Older servers quoted even ordinary user messages. Keep explicit exchanges
    // and reminder links, and defer the decision until the source page is loaded.
    const automatic = item.kind === "assistant_text" && parent?.role === "user"
      && !item.messageId?.startsWith("pinky-note:reminder:") && branches.get(parent.key)?.root.key === parent.key;
    const root = !automatic && parent && parent.key < target.key ? parent : target;
    const branch = branches.get(root.key) ?? { root, rows: [], delivered: new Set<string>() };
    branch.rows.push(row);
    if (typeof payload?.messageId === "string") branch.delivered.add(payload.messageId);
    branches.set(root.key, branch);
    branches.set(target.key, branch);
  }
  return branches;
}
