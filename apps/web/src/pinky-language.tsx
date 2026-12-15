import { createContext, useContext, useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import type { PinkyLanguage } from "@palmagent/shared";

const PinkyLanguageContext = createContext<PinkyLanguage>("en");
export const usePinkyLanguage = () => useContext(PinkyLanguageContext);

function subscribe(listener: () => void) {
  window.addEventListener("languagechange", listener);
  return () => window.removeEventListener("languagechange", listener);
}
function deviceLanguage(): PinkyLanguage {
  return navigator.languages.map(tag => tag.split("-")[0].toLowerCase()).find(tag => tag === "ko" || tag === "en") ?? "en";
}

export function PinkyLanguageProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const device = useSyncExternalStore(subscribe, deviceLanguage);
  const language = active ? device : "en";
  useLayoutEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = language;
    return () => { root.lang = previous; };
  }, [active, language]);
  return <PinkyLanguageContext.Provider value={language}>{children}</PinkyLanguageContext.Provider>;
}
