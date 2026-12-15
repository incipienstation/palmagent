import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PinkyLanguage } from "@palmagent/shared";
import { api } from "./api";
import { clientReadKeys } from "./client-query-keys";
import { queryClient } from "./query-client";
import { cacheSession } from "./query-lifecycle";

const PinkyLanguageContext = createContext<PinkyLanguage>("en");
export const usePinkyLanguage = () => useContext(PinkyLanguageContext);

export function usePinkyLanguageQuery(enabled: boolean) {
  return useQuery({ queryKey: clientReadKeys.pinkyLanguage(), queryFn: ({ signal }) => api.getPinkyLanguage(signal), enabled, retry: false });
}

export function PinkyLanguageProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const query = usePinkyLanguageQuery(active);
  const browserLanguage = navigator.languages.map(tag => tag.split("-")[0].toLowerCase()).find(tag => tag === "ko" || tag === "en") ?? "en";
  const language = active ? query.data ?? browserLanguage : "en";
  useLayoutEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = language;
    return () => { root.lang = previous; };
  }, [active, language]);
  return <PinkyLanguageContext.Provider value={language}>{children}</PinkyLanguageContext.Provider>;
}

export async function savePinkyLanguage(language: PinkyLanguage) {
  const generation = cacheSession();
  const saved = await api.setPinkyLanguage(language);
  if (generation === cacheSession()) queryClient.setQueryData(clientReadKeys.pinkyLanguage(), saved);
}
