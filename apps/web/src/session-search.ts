import { setActionState, useActionState } from "./action-state";
import type { TaskFilter } from "./lib/status";
import { navigate } from "./router";

export const sessionSearchScope = "session-search";
const queryKey = (scope: string) => `inbox:${scope}:query`;
const statusKey = (scope: string) => `inbox:${scope}:status`;

export function useTaskSearchState(scope: string) {
  const [query, setQuery] = useActionState(queryKey(scope), "");
  const [status, setStatus] = useActionState<TaskFilter>(statusKey(scope), "all");
  return { query, setQuery, status, setStatus };
}

// An expanded search includes archived tasks without changing the usual list's filters.
export function openSessionSearch(query: string) {
  setActionState(queryKey(sessionSearchScope), query);
  setActionState(statusKey(sessionSearchScope), "all");
  navigate("/tasks/search");
}
