import type { TaskState } from "@palmagent/shared";
import { useEffect, useRef } from "react";
import { useActionState } from "../action-state";
import { taskSpaceOrder } from "../lib/task-order";
import { useRepos } from "./useRepos";

export function useTaskSpaces(tasks: TaskState[], loading: boolean, repoId?: string) {
  // The task snapshot carries only repoId;
  // we join the human-friendly name client-side. If a task references a repo we
  // don't have yet (registered since the last fetch), refetch once — `tried`
  // bounds it to a single attempt per id so a deleted repo can't loop.
  const { repos, refresh, refreshing, loading: reposLoading, error: reposError, loaded: reposLoaded } = useRepos();
  const tried = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (reposLoading) return;
    const missing = tasks.filter((t) => !repos.has(t.repoId) && !tried.current.has(t.repoId));
    if (missing.length === 0) return;
    for (const t of missing) tried.current.add(t.repoId);
    void refresh().catch(() => {});
  }, [tasks, repos, refresh, reposLoading]);

  // Establish the order from the full snapshot, not search/filter results. Keep
  // live updates from moving a Space under a pointer; new Spaces append.
  const [spaceOrder, setSpaceOrder] = useActionState<string[]>("inbox:space-order", []);
  useEffect(() => {
    if (repoId || loading) return;
    const added = taskSpaceOrder(tasks).filter(id => !spaceOrder.includes(id));
    if (added.length) setSpaceOrder([...spaceOrder, ...added]);
  }, [tasks, repoId, loading, spaceOrder, setSpaceOrder]);
  return { repos, refresh, refreshing, reposError, reposLoaded, reposLoading, spaceOrder };
}
