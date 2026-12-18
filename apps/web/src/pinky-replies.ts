import { PinkyChoiceSchema } from "@palmagent/shared/requests";
import { type PinkyChoice, pinkyReplyTarget, readPinkyReply, type ConversationContentRef, type PinkyReplyTarget, type TranscriptRow } from "@palmagent/shared";

type MessageRow = Extract<TranscriptRow, { type: "message" }> & { content?: ConversationContentRef };
export interface PinkyReplyBranch {
  root: PinkyReplyTarget;
  rows: MessageRow[];
  delivered: Set<string>;
}

// History pages are contiguous and chronological. If the root precedes the
// oldest loaded page, its saved quote identifies which ancestor is missing.
export function pinkyConversation(rows: TranscriptRow[], legacy: boolean) {
  const clarifications = new Map<number, { answerId: string; labels: string[]; selected?: string }>();
  const finishedWorkers = new Set<string>();
  const decisions = new Set<string>();
  const choices = new Map<string, PinkyChoice>();
  const folded = new Set<number>();
  const branches = new Map<number, PinkyReplyBranch>();
  for (const row of rows) {
    if (row.type !== "message") continue;
    const item = row.item;
    const payload = item.kind === "status" ? item.event.payload as Record<string, unknown> : undefined;
    if (item.kind === "assistant_text" && item.messageId?.startsWith("pinky-note:worker:"))
      finishedWorkers.add(item.messageId.slice("pinky-note:worker:".length));
    // Leave the response visible as a normal message until its question is loaded.
    if (item.kind === "assistant_text" && item.messageId?.startsWith("pinky-note:decision:"))
      decisions.add(item.messageId.slice("pinky-note:decision:".length));
    if (payload?.pinkyChoice && typeof payload.messageId === "string" && payload.messageId.startsWith("pinky-response:")) {
      const id = payload.messageId.slice("pinky-response:".length);
      const choice = PinkyChoiceSchema.safeParse(payload.pinkyChoice);
      if (choice.success && decisions.has(id)) {
        choices.set(id, choice.data);
        folded.add(row.key);
        continue;
      }
    }
    const target = pinkyReplyTarget(item, legacy);
    if (!target) continue;
    const parent = item.kind === "assistant_text" ? item.replyTo : readPinkyReply(payload?.replyTo);
    if (item.kind === "assistant_text" && item.messageId?.startsWith("brain:") && item.pinkyOptions)
      clarifications.set(row.key, { ...item.pinkyOptions });
    const question = parent && clarifications.get(parent.key);
    if (parent && question && payload) {
      if (payload.messageId === question.answerId && typeof payload.text === "string" && question.labels.includes(payload.text)) {
        question.selected = payload.text;
        folded.add(row.key);
        continue;
      }
      // A free-form reply takes the place of the quick choices.
      if (!question.selected) clarifications.delete(parent.key);
    }
    // Older servers quoted even ordinary user messages. Keep explicit exchanges
    // and reminder links, and defer the decision until the source page is loaded.
    const automatic = item.kind === "assistant_text" && parent?.role === "user"
      && !item.messageId?.startsWith("pinky-note:worker:") && !item.messageId?.startsWith("pinky-note:reminder:") && branches.get(parent.key)?.root.key === parent.key;
    const root = !automatic && parent && parent.key < target.key ? parent : target;
    const branch = branches.get(root.key) ?? { root, rows: [], delivered: new Set<string>() };
    branch.rows.push(row);
    if (typeof payload?.messageId === "string") branch.delivered.add(payload.messageId);
    branches.set(root.key, branch);
    branches.set(target.key, branch);
  }
  return { branches, choices, clarifications, folded, finishedWorkers };
}
