import { useActionState } from "./action-state";

const key = "pref:pinky";

export function usePinkyPreference(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useActionState(key, () => {
    try { return localStorage.getItem(key) === "on"; } catch { return false; }
  });
  return [enabled, next => {
    try { localStorage.setItem(key, next ? "on" : "off"); } catch { /* Keep the in-tab choice. */ }
    setEnabled(next);
  }];
}
