import { peekActionState, setActionState } from "./action-state";
import { navigate } from "./router";

export const sessionSearchScope = "session-search";
export const sessionQueryKey = `inbox:${sessionSearchScope}:query`;

// An expanded search includes archived tasks without changing the usual list's filters.
export function openSessionSearch(query: string) {
  setActionState(sessionQueryKey, query);
  setActionState(`inbox:${sessionSearchScope}:status`, "all");
  navigate("/tasks/search");
}

export function openAllTasks(fromSidebar: boolean) {
  const query = fromSidebar && peekActionState<string>(sessionQueryKey);
  if (query && query.trim()) openSessionSearch(query);
  else navigate("/tasks");
}
