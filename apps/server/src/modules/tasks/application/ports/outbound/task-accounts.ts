import type { TaskAccounts, TaskAccountChange } from "@palmagent/shared";

export interface AccountProfiles {
  list(): TaskAccounts;
  directory(id: string): string;
  change(change: TaskAccountChange): void;
}
