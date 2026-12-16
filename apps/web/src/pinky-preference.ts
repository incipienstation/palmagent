import { peekActionState, useActionState } from "./action-state";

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

const brainKey = "pref:pinky-brain";
type Selection = NonNullable<import("@palmagent/shared").PinkyDevice["brain"]>;
function savedBrain(): Selection {
  try {
    const value = localStorage.getItem(brainKey);
    if (value === "chat" || value === "codex" || value === "claude") return value;
    if (value === "off") localStorage.removeItem(brainKey);
  } catch { /* Storage can be unavailable on this device. */ }
  return "chat";
}

export function usePinkyBrain(): [Selection, (selection: Selection) => void] {
  const [selection, set] = useActionState<Selection>(brainKey, savedBrain);
  return [selection, next => {
    try { localStorage.setItem(brainKey, next); } catch { /* Keep the in-tab choice. */ }
    set(next);
  }];
}

export function selectedBrain() {
  return peekActionState<Selection>(brainKey) ?? savedBrain();
}
