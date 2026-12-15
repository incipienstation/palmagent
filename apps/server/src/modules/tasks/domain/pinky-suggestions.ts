import { needsTaskAttention, taskTitle, type TaskState } from "@palmagent/shared";

type Reason = "awaiting_input" | "awaiting_approval" | "merged" | "quiet";

function taskLink(id: string) { return "/#/task/" + encodeURIComponent(id).replaceAll("(", "%28").replaceAll(")", "%29"); }
function displayTitle(task: TaskState, limit: number) {
  return taskTitle(task).replace(/\s+/g, " ").slice(0, limit).replace(/[\\`*_{}\[\]<>#~|]/g, "\\$&");
}

export function nextPinkySuggestion(projects: TaskState[], now: number, receipts: { key: string; ts: number }[]) {
  const seen = new Map(receipts.map(({ key, ts }) => [key, ts]));
  const decisions = new Set(receipts.flatMap(({ key }) =>
    key.startsWith("decisions:") ? key.slice("decisions:".length).split(",") : []));
  const priority: Record<Reason, number> = { awaiting_input: 0, awaiting_approval: 0, merged: 1, quiet: 2 };
  const candidates = projects.flatMap(task => {
    let reason: Reason;
    if (task.status === "awaiting_input" || task.status === "awaiting_approval") reason = task.status;
    else if (task.status !== "idle" || task.pinnedAt) return [];
    else if (task.prs?.length && task.prs.every(pr => pr.status === "merged")) reason = "merged";
    else if (task.lastActivityAt <= now - 7 * 86400_000) reason = "quiet";
    else return [];
    let key = reason + ":" + task.taskId;
    if (reason === "awaiting_input" || reason === "awaiting_approval") {
      const request = reason === "awaiting_input" ? task.pendingInput?.requestId : task.pendingApproval?.requestId;
      const identity = encodeURIComponent(task.taskId) + "/" + (request ? "r" + encodeURIComponent(request) : "t" + task.lastActivityAt);
      // Older individual notes only identify the task. A newer activity can represent a new request.
      const legacy = Math.max(seen.get("awaiting_input:" + task.taskId) ?? -1, seen.get("awaiting_approval:" + task.taskId) ?? -1);
      if (decisions.has(identity) || legacy >= task.lastActivityAt) return [];
      key = "decisions:" + identity;
    } else if (seen.has(key)) return [];
    return [{ task, reason, key }];
  }).sort((a, b) => priority[a.reason] - priority[b.reason] || b.task.lastActivityAt - a.task.lastActivityAt ||
    a.task.taskId.localeCompare(b.task.taskId));
  const first = candidates[0];
  if (!first) return;
  const waiting = candidates.filter(({ task }) => needsTaskAttention(task.status)).slice(0, 3);
  if (waiting.length < 2) return { key: first.key, text: suggestionText(first) };
  // One immutable note receipt records every covered task, including across a restart.
  const key = "decisions:" + waiting.map(item => item.key.slice("decisions:".length)).join(",");
  const links = waiting.map(({ task, reason }) =>
    `- [${displayTitle(task, 90)}](${taskLink(task.taskId)}) — ${reason === "awaiting_approval" ? "needs approval" : "needs your input"}`);
  return { key, text: "These tasks need a decision.\n\n" + links.join("\n") };
}

function suggestionText({ task, reason }: { task: TaskState; reason: Reason }) {
  const name = displayTitle(task, 220);
  const text = needsTaskAttention(task.status)
    ? `“${name}” is waiting for your ${reason === "awaiting_approval" ? "approval" : "input"}. Want me to look at what it needs?`
    : reason === "merged" ? `The pull requests for “${name}” have merged. Shall we check whether anything is left before archiving it?`
    : `“${name}” has been quiet for a week. Would you like to pick it up again?`;
  return text + "\n\n[Open task](" + taskLink(task.taskId) + ")";
}
