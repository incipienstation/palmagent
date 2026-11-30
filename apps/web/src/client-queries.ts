import { queryOptions } from "@tanstack/react-query";
import type { AgentKind, SkillContext } from "@palmagent/shared";
import { api } from "./api";
import { clientReadKeys } from "./client-query-keys";

const FIVE_MINUTES = 5 * 60_000;

export const reposQueryOptions = () => queryOptions({
  queryKey: clientReadKeys.repos(),
  queryFn: ({ signal }) => api.listRepos(signal),
  staleTime: 30_000,
  gcTime: FIVE_MINUTES,
  retry: false,
});

export const modelCatalogQueryOptions = (agent: AgentKind, taskId?: string, accountId?: string) => queryOptions({
  queryKey: [...clientReadKeys.modelCatalog(), agent, taskId ?? null, ...(accountId ? [accountId] : [])],
  queryFn: ({ signal }) => api.modelCatalog(agent, taskId, signal, accountId),
  staleTime: FIVE_MINUTES,
  gcTime: FIVE_MINUTES,
  retry: false,
});

export const usageQueryOptions = () => queryOptions({
  queryKey: clientReadKeys.usage(),
  queryFn: ({ signal }) => api.getUsage(signal),
  staleTime: 10_000,
  gcTime: FIVE_MINUTES,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

export const routinesQueryOptions = () => queryOptions({
  queryKey: clientReadKeys.routines(),
  queryFn: ({ signal }) => api.listRoutines(signal),
  staleTime: 30_000,
  gcTime: FIVE_MINUTES,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

export const routineRunsQueryOptions = (routineId: string, kind: "agent" | "script") => queryOptions({
  queryKey: clientReadKeys.routineRuns(routineId, kind),
  queryFn: ({ signal }) => api.routineRuns(routineId, signal),
  staleTime: kind === "script" ? 0 : 10_000,
  gcTime: FIVE_MINUTES,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

export const skillsQueryOptions = (context?: SkillContext) => queryOptions({
  queryKey: clientReadKeys.skills(context ?? null),
  queryFn: ({ signal }) => {
    if (!context) throw new Error("Skill context is required.");
    return api.skills(context, signal);
  },
  staleTime: 10_000,
  gcTime: 60_000,
  retry: false,
});

export const agentInstallationsQueryOptions = () => queryOptions({
  queryKey: clientReadKeys.agentInstallations(),
  queryFn: ({ signal }) => api.agentInstallations(signal),
  staleTime: 30_000,
  retry: false,
});

export const agentLimitsQueryOptions = (agent: AgentKind) => queryOptions({
  queryKey: clientReadKeys.agentLimits(agent),
  queryFn: ({ signal }) => api.agentLimits(agent, signal),
  staleTime: FIVE_MINUTES,
  retry: false,
});
