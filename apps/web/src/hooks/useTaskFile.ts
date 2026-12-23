import { downloadBlob } from "../download-blob";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { clientReadKeys } from "../client-query-keys";

export function useTaskFile(taskId: string, path: string) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: [...clientReadKeys.all, "task-file", taskId, path],
    queryFn: ({ signal }) => api.taskFile(taskId, path, signal),
    gcTime: 0, staleTime: 0, retry: false,
  });
  async function download(signal: AbortSignal) {
    if (!data) throw new Error("File unavailable.");
    const blob = await api.downloadTaskFile(taskId, path, data.revision, signal);
    signal.throwIfAborted();
    if (blob.size !== data.size) throw new Error("The download was incomplete. Please try again.");
    downloadBlob(blob, data.name);
  }
  return { data, error, isFetching, refetch, download };
}
