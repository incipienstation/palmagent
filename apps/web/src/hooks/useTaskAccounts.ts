import type { TaskAccountChange } from "@palmagent/shared";
import { queryClient } from "../query-client";
import { cacheSession } from "../query-lifecycle";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { clientReadKeys } from "../client-query-keys";

export const accountQueryKey = [...clientReadKeys.agents(), "accounts"] as const;
export function useTaskAccounts(enabled = true) {
  return useQuery({ queryKey: accountQueryKey, queryFn: ({ signal }) => api.accounts.list(signal), enabled, retry: false });
}

export function useChangeAccount() {
  return useMutation({
    mutationFn: async (change: TaskAccountChange) => {
      const generation = cacheSession();
      const result = await api.accounts.change(change);
      if (generation === cacheSession()) queryClient.setQueryData(accountQueryKey, result);
    },
  });
}
