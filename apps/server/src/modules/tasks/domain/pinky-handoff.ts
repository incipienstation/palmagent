import { legacyPinkyCaption, payload, type ConversationItem } from "@palmagent/shared";

export function recentPinkyChat(history: ConversationItem[] | undefined, legacy: boolean) {
  return history?.flatMap(row => {
    if (row.type !== "message") return [];
    const item = row.item;
    if (item.kind === "assistant_text") return [{ role: "assistant", text: item.text.slice(-1600) }];
    if (item.kind !== "status") return [];
    const p = payload(item);
    if (!["dispatch", "followup", "steer"].includes(String(p.subtype)) || typeof p.text !== "string") return [];
    const text = p.subtype === "dispatch" && legacy ? legacyPinkyCaption(p.text) : p.text;
    return [{ role: "user", text: text.slice(-1600) }];
  }).slice(-12);
}
