import { useEffect, useMemo, useState } from "react";
import { useActionState } from "@/action-state";
import type { Inbox } from "@/hooks/useInbox";
import { useRepos } from "@/hooks/useRepos";
import { selectedSpaceKey, spaceActivities } from "@/space-context";

export function useSpaceList(inbox: Inbox, repoId: string | undefined, docked: boolean) {
  const { tasks, loading } = inbox;
  const { repos, loading: reposLoading, loaded, error, refresh, refreshing } = useRepos();
  const [lastSpace, selectSpace] = useActionState(selectedSpaceKey, "");
  const [query, setQuery] = useActionState("spaces:query", "");
  const activities = useMemo(() => spaceActivities(tasks), [tasks]);

  // Keep rows under the pointer while activity changes. Rank newcomers together
  // by recency and remember their places only once the initial tasks arrive.
  const [positions, setPositions] = useState(() => new Map<string, number>());
  const rows = useMemo(() => [...repos.values()].sort((a, b) => {
    if (!loading) {
      const position = (positions.get(a.id) ?? positions.size) - (positions.get(b.id) ?? positions.size);
      if (position) return position;
    }
    return (activities.get(b.id)?.latest ?? 0) - (activities.get(a.id)?.latest ?? 0) || a.name.localeCompare(b.name);
  }), [repos, activities, loading, positions]);
  useEffect(() => {
    if (loading || rows.every(repo => positions.has(repo.id))) return;
    const next = new Map(positions);
    for (const repo of rows) if (!next.has(repo.id)) next.set(repo.id, next.size);
    setPositions(next);
  }, [rows, loading, positions]);

  // Filtering the sidebar must not replace the open Space.
  const current = repoId ?? (docked && !loading ? rows[0]?.id : undefined);
  useEffect(() => {
    if (current && repos.has(current) && lastSpace !== current) selectSpace(current);
  }, [current, lastSpace, repos, selectSpace]);
  const pending = reposLoading || docked && loading && !inbox.error;
  const retry = { busy: refreshing, onRetry: () => void refresh().catch(() => {}) };
  return { current, rows, activities, repos, query, setQuery, pending, loaded, error, retry, refresh };
}
