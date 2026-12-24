import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PINKY_WORKSPACE_ID, type PinkyDevice, type PinkyPreferenceChange } from "@palmagent/shared";
import { peekActionState, useActionState } from "./action-state";
import { api } from "./api";
import { readDraft, readMap } from "./hooks/useDraft";
import { DEFAULT_OPTION } from "./model-choices";
import { cacheSession } from "./query-lifecycle";
import { toast } from "./components/ui/toaster";

const key = "pref:pinky";
const queryKey = ["pinky", "preference"] as const;
const brainKey = "pref:pinky-brain";
type Selection = NonNullable<PinkyDevice["brain"]>;

function savedBrain(): Selection {
  try {
    const value = localStorage.getItem(brainKey);
    if (value === "chat" || value === "codex" || value === "claude") return value;
    if (value === "off") localStorage.removeItem(brainKey);
  } catch { /* Storage can be unavailable on this device. */ }
  return "chat";
}

export function selectedBrain() {
  return peekActionState<Selection>(brainKey) ?? savedBrain();
}

// Seed a first room with the same provider preferences as opening Pinky from navigation.
// An existing room always keeps its own account, model and permission.
function enable(migrate = false): PinkyPreferenceChange {
  const preferred = readDraft("pref:dispatch-agent");
  const agent = preferred === "codex" || preferred === "antigravity" ? preferred : "claude";
  const option = (name: string) => {
    const value = readMap<string>("pref:dispatch-" + name)[agent];
    return typeof value === "string" && value !== DEFAULT_OPTION ? value : undefined;
  };
  return { type: "enable", brain: selectedBrain(), ...(migrate && { migrate: true }), home: {
    agent, accountId: readDraft("draft:dispatch-account:" + PINKY_WORKSPACE_ID) || undefined,
    model: option("model"), effort: option("effort"), permission: option("permission"),
  } };
}

export function usePinkyPreference() {
  const client = useQueryClient();
  const preference = useQuery({
    queryKey, staleTime: 30_000, refetchOnWindowFocus: "always", retry: false,
    async queryFn({ signal }) {
      const current = await api.pinkyPreference(signal);
      // Only a browser that previously enabled Pinky can initialize an unset server.
      if (!signal.aborted && current.enabled === null && readDraft(key) === "on") return api.configurePinky(enable(true));
      return current;
    },
  });
  const change = useMutation({
    onMutate: () => client.cancelQueries({ queryKey }),
    mutationFn: async (enabled: boolean) => {
      const session = cacheSession();
      const result = await api.configurePinky(enabled ? enable() : { type: "disable" });
      if (session !== cacheSession()) return;
      client.setQueryData(queryKey, result);
      try { localStorage.setItem(key, result.enabled ? "on" : "off"); } catch { /* Server owns the preference. */ }
    },
    onError: () => {
      void preference.refetch();
      toast({ title: "Couldn’t save the Pinky setting. Try again.", variant: "destructive" });
    },
  });
  return [preference.data?.enabled ?? (preference.isError && readDraft(key) === "on"), change.mutate,
    change.isPending || preference.isPending, preference.isError] as const;
}

export function usePinkyBrain() {
  const [selection, set] = useActionState<Selection>(brainKey, savedBrain);
  const change = useMutation({
    mutationFn: async (brain: Selection) => {
      const session = cacheSession();
      const { enabled } = await api.configurePinky({ type: "brain", brain });
      if (session !== cacheSession()) return;
      if (!enabled) throw new Error("Pinky is off");
      try { localStorage.setItem(brainKey, brain); } catch { /* Keep the in-tab choice. */ }
      set(brain);
    },
  });
  return [selection, change.mutate, change.isPending, change.isError] as const;
}
