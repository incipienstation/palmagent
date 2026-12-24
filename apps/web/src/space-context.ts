import { needsResponse } from "./lib/task-order";
import { AGENT_NAMES, taskTitle, type Repo, type TaskState } from "@palmagent/shared";

export const selectedSpaceKey = "spaces:selected";
export const spacePath = (repoId: string) => `/spaces/${encodeURIComponent(repoId)}`;
export const newTaskPath = (repoId?: string) => repoId ? `/new/space/${encodeURIComponent(repoId)}` : "/new";

// A folder named after its Space adds no information beside that name.
function spaceContext(repo: Repo) {
  const parts = repo.path.split("/").filter(Boolean);
  const namedFolder = parts.at(-1)?.toLowerCase() === repo.name.toLowerCase();
  if (namedFolder) parts.pop();
  return { parts, namedFolder };
}

export function spaceQualifier(repo: Repo, repos: Map<string, Repo>): string | undefined {
  const peers = [...repos.values()].filter(other => other.id !== repo.id && other.name === repo.name);
  if (!peers.length) return;
  const { parts } = spaceContext(repo);
  const others = peers.map(other => spaceContext(other).parts);
  for (let length = 1; length <= parts.length; length++) {
    const suffix = parts.slice(-length).join("/");
    if (!others.some(peer => peer.slice(-length).join("/") === suffix)) return suffix;
  }
  // A root path or two custom labels can have identical shortened context.
  return peers.some(other => other.path === repo.path) ? repo.id : repo.path;
}

export function spaceLabel(repoId: string, repos: Map<string, Repo>) {
  const repo = repos.get(repoId);
  if (!repo) return "Unavailable Space";
  const qualifier = spaceQualifier(repo, repos);
  if (!qualifier) return repo.name;
  if (qualifier === repo.path) return repo.path;
  return qualifier + (spaceContext(repo).namedFolder ? "/" : " · ") + repo.name;
}

// Use the name shown in the UI as well as the folder path. Many tasks can
// share one Space, so resolve its distinguishing label only once per search.
export function spaceMatcher(repos: Map<string, Repo>) {
  const labels = new Map<string, string>();
  return (repo: Repo, needle: string) => {
    if (repo.name.toLocaleLowerCase().includes(needle) || repo.path.toLocaleLowerCase().includes(needle)) return true;
    let label = labels.get(repo.id);
    if (!label) {
      label = spaceLabel(repo.id, repos).toLocaleLowerCase();
      labels.set(repo.id, label);
    }
    return label.includes(needle);
  };
}

export function taskMatcher(repos: Map<string, Repo>) {
  const matchesSpace = spaceMatcher(repos);
  return (task: TaskState, needle: string) => {
    const repo = repos.get(task.repoId);
    return [taskTitle(task), task.prompt, AGENT_NAMES[task.agent]].some(text => text?.toLocaleLowerCase().includes(needle))
      || !!repo && matchesSpace(repo, needle);
  };
}

export function spaceDetail(repo: Repo, repos: Map<string, Repo>, needle: string) {
  const qualifier = spaceQualifier(repo, repos);
  if (needle && !repo.name.toLocaleLowerCase().includes(needle) && !qualifier?.toLocaleLowerCase().includes(needle)) {
    return repo.path;
  }
  return qualifier;
}

export function taskDirectoryFor(task: TaskState, repos: Map<string, Repo>): string {
  return task.worktreePath ?? repos.get(task.repoId)?.path ?? `repo:${task.repoId}`;
}

export type SpaceActivity = { latest: number; attention: number; running: number; queued: number };

export function spaceActivities(tasks: readonly TaskState[]): Map<string, SpaceActivity> {
  const spaces = new Map<string, SpaceActivity>();
  for (const task of tasks) {
    if (task.status === "archived") continue;
    let activity = spaces.get(task.repoId);
    if (!activity) { activity = { latest: 0, attention: 0, running: 0, queued: 0 }; spaces.set(task.repoId, activity); }
    activity.latest = Math.max(activity.latest, task.lastActivityAt);
    if (needsResponse(task)) activity.attention++;
    if (task.status === "running") activity.running++;
    if (task.status === "queued") activity.queued++;
  }
  return spaces;
}

export function spaceActivitySummary(activity?: SpaceActivity): string {
  if (!activity) return "No tasks yet";
  const { attention, running, queued } = activity;
  return [
    attention ? `${attention} ${attention === 1 ? "needs" : "need"} attention` : "",
    running ? `${running} working` : queued ? `${queued} queued` : "",
  ].filter(Boolean).join(" · ");
}
