import { useReadError } from "@/hooks/useReadError";
import type { useTaskAccounts } from "@/hooks/useTaskAccounts";
import { ViewState } from "@/shared/ui/patterns/ViewState";

export function AccountState({ query }: { query: ReturnType<typeof useTaskAccounts> }) {
  const error = useReadError(query);
  return <ViewState compact label="Loading accounts" pending={query.isFetching} hasRows={!!query.data} loaded={!!query.data}
    error={error} retry={{ busy: query.isFetching, onRetry: () => void query.refetch() }} />;
}
