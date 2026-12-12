import { forgetActionState, peekActionState } from "./action-state";
import { navigate } from "./router";

export const sessionSearchScope = "session-search";
export const sessionQueryKey = `inbox:${sessionSearchScope}:query`;

// An expanded search includes archived tasks without changing the usual list's filters.
export function openAllTasks(fromSidebar: boolean) {
  const expand = fromSidebar && peekActionState<string>(sessionQueryKey)?.trim();
  if (expand) forgetActionState(`inbox:${sessionSearchScope}:status`);
  navigate(expand ? "/tasks/search" : "/tasks");
}
