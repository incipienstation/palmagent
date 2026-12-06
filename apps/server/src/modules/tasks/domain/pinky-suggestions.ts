import { needsTaskAttention, taskTitle, type TaskState } from "@palmagent/shared";

type Reason = "awaiting_input" | "awaiting_approval" | "merged" | "quiet";

export function pinkySuggestions(projects: TaskState[], now: number) {
  const priority: Record<Reason, number> = { awaiting_input: 0, awaiting_approval: 0, merged: 1, quiet: 2 };
  return projects.flatMap(task => {
    let reason: Reason;
    if (task.status === "awaiting_input" || task.status === "awaiting_approval") reason = task.status;
    else if (task.status !== "idle" || task.pinnedAt) return [];
    else if (task.prs?.length && task.prs.every(pr => pr.status === "merged")) reason = "merged";
    else if (task.lastActivityAt <= now - 7 * 86400_000) reason = "quiet";
    else return [];
    return [{ task, reason, key: reason + ":" + task.taskId }];
  }).sort((a, b) => priority[a.reason] - priority[b.reason] || b.task.lastActivityAt - a.task.lastActivityAt);
}

export function suggestionText({ task, reason }: { task: TaskState; reason: Reason }) {
  const name = taskTitle(task).slice(0, 220).replace(/[\\`*_{}\[\]<>#~|]/g, "\\$&");
  const text = needsTaskAttention(task.status)
    ? `“${name}” is waiting for your ${reason === "awaiting_approval" ? "approval" : "input"}. Want me to look at what it needs?`
    : reason === "merged" ? `The pull requests for “${name}” have merged. Shall we check whether anything is left before archiving it?`
    : `“${name}” has been quiet for a week. Would you like to pick it up again?`;
  return text + "\n\n[Open task](/#/task/" + encodeURIComponent(task.taskId) + ")";
}
