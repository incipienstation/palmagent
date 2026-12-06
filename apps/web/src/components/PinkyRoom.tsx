import { useEffect, useState } from "react";
import { needsTaskAttention, taskTitle, type Repo, type TaskState } from "@palmagent/shared";
import { MessagesSquare } from "lucide-react";
import { navigate } from "../router";
import { statusLabel } from "../lib/status";
import { spaceQualifier } from "../space-context";
import { Button } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { EmptyState } from "./EmptyState";

export interface PinkyRoomData { tasks: TaskState[]; repos: Map<string, Repo>; loading: boolean }

function openTask(task: TaskState) { navigate("/task/" + encodeURIComponent(task.taskId)); }

export function PinkyRoom({ room, onResearch, canSuggest }: {
  room: PinkyRoomData; onResearch: () => void; canSuggest: boolean;
}) {
  const ordered = room.tasks.filter(task => task.status !== "archived").sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const due = (task: TaskState) => task.origin === "pinky" && task.status !== "cancelled" && task.pinkyReminderAt !== undefined && task.pinkyReminderAt <= now;
  const reminders = ordered.filter(due);
  const threads = ordered.filter(task => task.origin === "pinky" && !due(task));
  const waiting = ordered.filter(task => !task.origin && needsTaskAttention(task.status));
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  const idle = ordered.filter(task => !task.origin && task.status === "idle" && !task.pinnedAt);
  const merged = idle.find(task => task.prs?.length && task.prs.every(pr => pr.status === "merged"));
  const revisit = merged ?? idle.find(task => task.lastActivityAt <= cutoff);
  function item(task: TaskState, reason: string) {
    const repo = room.repos.get(task.repoId);
    const space = repo && (spaceQualifier(repo, room.repos) ?? repo.name);
    return <li key={task.taskId}>
      <Button variant="ghost" className="h-auto min-h-11 w-full justify-start px-2 py-2 text-left" onClick={() => openTask(task)}>
        <span className="min-w-0">
          <span className="block truncate font-medium">{taskTitle(task)}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{[space, reason].filter(Boolean).join(" · ")}</span>
        </span>
      </Button>
    </li>;
  }
  const status = (task: TaskState) => item(task, statusLabel(task.status, task.interrupted, task.sessionControl));
  return <ScrollArea className="flex-1" contentClassName="px-3 pb-3">
    {room.loading && !ordered.length ? <EmptyState pending icon={MessagesSquare} title="Loading threads" /> : <>
      {(reminders.length > 0 || waiting.length > 0 || revisit) && <section aria-label="From Pinky">
        <h2 className="px-2 pt-3 text-xs font-medium text-muted-foreground">From Pinky</h2>
        <ul>{reminders.map(task => item(task, "Reminder due"))}{waiting.slice(0, 3).map(status)}{revisit && item(revisit, merged ? "Pull requests merged · Review for archive" : "Quiet for a week · Review session")}</ul>
        {waiting.length > 3 && <details className="px-2">
          <summary className="cursor-pointer py-2 text-sm">{waiting.length - 3} more waiting</summary>
          <ul>{waiting.slice(3).map(status)}</ul>
        </details>}
      </section>}
      {threads.length > 0 && <section aria-label="Your threads">
        <h2 className="px-2 pt-3 text-xs font-medium text-muted-foreground">Your threads</h2>
        <ul>{threads.map(status)}</ul>
      </section>}
      {!reminders.length && !waiting.length && !revisit && !threads.length && <EmptyState icon={MessagesSquare} title="Start a thread" subtitle="Ask about a project or explore an idea in a Space." />}
      {canSuggest && <Button variant="outline" size="sm" className="mx-2 mt-3" onClick={onResearch}>Research an idea</Button>}
    </>}
  </ScrollArea>;
}

export function PinkyContext({ tasks }: { tasks: readonly TaskState[] }) {
  if (!tasks.length) return null;
  return <details className="px-2 text-xs text-muted-foreground">
    <summary className="cursor-pointer py-1">Context from {tasks.length} recent {tasks.length === 1 ? "task" : "tasks"}</summary>
    <ul className="max-h-24 overflow-auto">{tasks.map(task => <li key={task.taskId} className="truncate py-0.5">{taskTitle(task)}</li>)}</ul>
  </details>;
}
