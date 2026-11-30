import { z } from "zod";
import { AGENT_KINDS, type AgentKind } from "./events.js";

export interface TaskAccount {
  id: string;
  agent: AgentKind;
  name: string;
  enabled: boolean;
  available: boolean;
}
export interface TaskAccounts {
  accounts: TaskAccount[];
  defaults: Record<string, Partial<Record<AgentKind, string>>>;
}
const name = z.string().trim().min(1).max(80);
export const TaskAccountChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), agent: z.enum(["codex","claude"]), name, directory: z.string().trim().min(1).max(4096) }),
  z.object({ action: z.literal("edit"), id: z.string().min(1), name, enabled: z.boolean() }),
  z.object({ action: z.literal("default"), repoId: z.string().min(1), agent: z.enum(AGENT_KINDS), id: z.string().min(1).nullable() }),
]);
export type TaskAccountChange = z.infer<typeof TaskAccountChangeSchema>;
export function installationAccounts(): TaskAccounts {
  return { accounts: AGENT_KINDS.map(agent => ({ id: "local-" + agent, agent, name: "Local account", enabled: true, available: true })), defaults: {} };
}

/** A configured but unavailable default always needs an explicit replacement. */
export function taskAccount(settings: TaskAccounts, agent: AgentKind, repoId?: string, selected?: string) {
  const accounts = settings.accounts.filter(account => account.agent === agent && account.enabled);
  const id = selected ?? (repoId && settings.defaults[repoId]?.[agent]);
  const account = id ? accounts.find(candidate => candidate.id === id) : accounts.length === 1 ? accounts[0] : undefined;
  return account?.available ? account : undefined;
}
