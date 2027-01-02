import { useStoredPreference } from "@/hooks/useStoredPreference";

export function useTaskGrouping(layout: "desktop" | "mobile") {
  const key = `pref:${layout}-task-grouping`;
  return useStoredPreference<"space" | "status">(key, () => {
    try { return localStorage.getItem(key) === "space" ? "space" : "status"; }
    catch { return "status"; }
  });
}
