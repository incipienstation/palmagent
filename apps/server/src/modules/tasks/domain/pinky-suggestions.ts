import { needsTaskAttention, taskTitle, type PinkyLanguage, type TaskState } from "@palmagent/shared";
import { pinkyText } from "./pinky-text.js";

export interface ReviewProject { task: TaskState; decision?: string }

// Bound the snapshot, keeping unresolved decisions visible. Only Brain decides
// whether a project warrants an interruption and which related items belong together.
export function reviewProjects(projects: TaskState[], receipts: { key: string; ts: number }[]) {
  const seen = new Map(receipts.map(({ key, ts }) => [key, ts]));
  const decisions = new Set(receipts.flatMap(({ key }) =>
    key.startsWith("decisions:") ? key.slice("decisions:".length).split(",") : []));
  return projects.flatMap<ReviewProject>(task => {
    if (!needsTaskAttention(task.status))
      return task.status === "idle" || task.status === "failed" ? [{ task }] : [];
    const request = task.status === "awaiting_input" ? task.pendingInput?.requestId : task.pendingApproval?.requestId;
    const decision = encodeURIComponent(task.taskId) + "/" + (request ? "r" + encodeURIComponent(request) : "t" + task.lastActivityAt);
    const legacy = Math.max(seen.get("awaiting_input:" + task.taskId) ?? -1, seen.get("awaiting_approval:" + task.taskId) ?? -1);
    if (decisions.has(decision) || legacy >= task.lastActivityAt) return [];
    return [{ task, decision }];
  }).sort((a, b) => Number(!!b.decision) - Number(!!a.decision) || b.task.lastActivityAt - a.task.lastActivityAt ||
    a.task.taskId.localeCompare(b.task.taskId)).slice(0, 20);
}

export function projectNote(projects: ReviewProject[], digest: string, message: string, language: PinkyLanguage) {
  const decisions = projects.flatMap(project => project.decision ? [project.decision] : []);
  const key = decisions.length ? "decisions:" + decisions.join(",") : "insight:" + digest + ":" + projects[0].task.taskId;
  const copy = pinkyText[language];
  const links = projects.map(({ task }) => {
    const url = "/#/task/" + encodeURIComponent(task.taskId).replaceAll("(", "%28").replaceAll(")", "%29");
    if (projects.length === 1) return `[${copy.openTask}](${url})`;
    const title = taskTitle(task).replace(/\s+/g, " ").slice(0, 90).replace(/[\`*_{}\[\]<>#~|]/g, "\\$&");
    const reason = task.status === "awaiting_approval" ? copy.awaiting_approval : task.status === "awaiting_input" ? copy.awaiting_input : "";
    return `- [${title}](${url})` + (reason ? " — " + reason : "");
  });
  return { key, text: message + "\n\n" + links.join("\n") };
}
