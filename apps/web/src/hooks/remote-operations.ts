import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { CreateTaskRequest, MessageAction, PinkyAction, SubmitMessage } from "@palmagent/shared";
import type { CreateTerminalRequest } from "@palmagent/shared/terminals";
import { api, setOnUnauthorized } from "../api";

/** Feature use cases consumed by views; transport details remain in api-client. */
export function useTaskOperations(taskId: string) {
  return useMemo(() => ({
    schedulePinkyReminder: (input: import("@palmagent/shared").PinkyReminderCommandRequest) => api.schedulePinkyReminder(taskId, input),
    switchPinkyAccount: (input: import("@palmagent/shared").PinkyAccountRequest) => api.switchPinkyAccount(taskId, input),
    setPinkyReminder: (at: number | null, endpoint?: string, replyToKey?: number) => api.setPinkyReminder(taskId, at, endpoint, replyToKey),
    handoff: () => api.handoff(taskId),
    messageAction: (messageId: string, input: MessageAction) => api.messageAction(taskId, messageId, input),
    submitMessage: (input: SubmitMessage) => api.submitMessage(taskId, input),
    getTask: () => api.getTask(taskId),
    cancel: () => api.cancel(taskId),
    resumeQueue: () => api.resumeQueue(taskId),
    compact: (input: import("@palmagent/shared").CompactTaskRequest) => api.compact(taskId, input),
    answer: (input: Parameters<typeof api.answer>[1]) => api.answer(taskId, input),
    approve: (input: Parameters<typeof api.approve>[1]) => api.approve(taskId, input),
  }), [taskId]);
}

export function useDispatchOperations() {
  return useMemo(() => ({ createTask: (input: CreateTaskRequest) => api.createTask(input),
    schedulePinkyReminder: api.schedulePinkyReminder, getTask: (id: string) => api.getTask(id) }), []);
}

export function useSpaceOperations() {
  return useMemo(() => ({ update: (id: string, baseRef: string) => api.updateRepo(id, { defaultBaseRef: baseRef }) }), []);
}

export function useRepositoryBrowserOperations() {
  return useMemo(() => ({
    discover: (refresh?: boolean, signal?: AbortSignal) => api.discoverRepos(refresh, signal),
    validatePath: (path: string, signal?: AbortSignal) => api.validateRepoPath(path, signal),
    listDirectory: (path?: string, signal?: AbortSignal) => api.listFs(path, signal),
  }), []);
}

export function useTerminalOperations() {
  return useMemo(() => ({
    list: (query?: { taskId?: string; repoId?: string }) => api.terminals.list(query),
    create: (input: CreateTerminalRequest) => api.terminals.create(input),
    rename: (id: string, title: string) => api.terminals.rename(id, title),
    terminate: (id: string) => api.terminals.terminate(id),
    ticket: (id: string) => api.terminals.ticket(id),
  }), []);
}

export function useAuthOperations() {
  return useMemo(() => ({
    setUnauthorizedHandler: (handler: (() => void) | null) => setOnUnauthorized(handler),
    me: () => api.auth.me(),
    githubStart: api.auth.githubStart,
    loginOptions: () => api.auth.loginOptions(),
    loginVerify: (response: Parameters<typeof api.auth.loginVerify>[0]) => api.auth.loginVerify(response),
    registerOptions: (token: string) => api.auth.registerOptions(token),
    registerVerify: (response: Parameters<typeof api.auth.registerVerify>[0], label?: string) => api.auth.registerVerify(response, label),
  }), []);
}

export function useSecurityOperations() {
  return useMemo(() => ({
    me: api.auth.me,
    passkeys: api.auth.passkeys,
    reauthenticateOptions: api.auth.reauthenticateOptions,
    reauthenticateVerify: api.auth.reauthenticateVerify,
    enrollToken: api.auth.enrollToken,
    removePasskey: api.auth.removePasskey,
    devices: api.auth.devices,
    revokeDevices: api.auth.revokeDevices,
  }), []);
}

export function usePinkyHome(settings: import("@palmagent/shared").PinkyHomeRequest | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["pinky", "open-home", settings], queryFn: () => api.openPinkyHome(settings!),
    enabled: enabled && !!settings, retry: false, gcTime: 0, staleTime: Infinity,
  });
}

export function usePinkyResult(room: string, job: string, open: boolean) {
  return useQuery({ queryKey: ["pinky", "result", room, job], enabled: open && !!room && !!job, gcTime: 0, retry: false,
    queryFn: ({ signal }) => api.pinkyResult(room, job, signal) });
}

export function usePinkyActivity(id: string, enabled: boolean, running: boolean) {
  const client = useQueryClient();
  const queryKey = ["pinky", "activity", id];
  const query = useQuery({ queryKey, enabled, retry: false, gcTime: 0,
    queryFn: ({signal}) => api.pinkyActivity(id, signal),
    refetchInterval: q => running || q.state.data?.jobs.some(job => job.state === "running" && !job.prompts.length)
      ? 1500 : q.state.data?.jobs.some(job => job.state !== "done") ? 3000 : 12000 });
  // Several workers can ask at once. Track every in-flight action, even when
  // this observer has moved to a different question.
  const pending = useMutationState({
    filters: { mutationKey: queryKey, status: "pending" },
    select: mutation => mutation.state.variables as PinkyAction,
  });
  const action = useMutation({
    mutationKey: queryKey,
    mutationFn: (input: PinkyAction) => api.pinkyAction(id, input),
    // Overlapping responses can arrive in any order. Read the current snapshot
    // instead of replacing the whole room with an older action response.
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return { query, action, pending };
}

export function useCurrentPinkyHome() {
  return useQuery({ queryKey: ["pinky", "home"], queryFn: ({ signal }) => api.pinkyHome(signal),
    gcTime: 0, retry: false, refetchOnMount: "always" });
}

export function usePinkyMemory() {
  const queryKey = ["pinky", "memory"];
  const client = useQueryClient();
  const state = useQuery({ queryKey, queryFn: ({ signal }) => api.pinkyMemory(signal), gcTime: 0, retry: false });
  const change = useMutation({
    mutationFn: api.updatePinkyMemory,
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: next => client.setQueryData(queryKey, next),
  });
  return { state, change };
}

export function usePinkyMessageSearch(query: string) {
  return useQuery({ queryKey: ["pinky", "search", query], enabled: !!query, gcTime: 0, retry: false,
    queryFn: ({ signal }) => api.searchPinkyMessages(query, signal) });
}
