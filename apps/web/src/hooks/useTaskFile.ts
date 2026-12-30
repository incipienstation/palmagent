import { downloadBlob } from "../download-blob";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { clientReadKeys } from "../client-query-keys";

export function useTaskFile(taskId: string, path: string, message?: number) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: [...clientReadKeys.all, "task-file", taskId, path, message],
    queryFn: ({ signal }) => api.taskFile(taskId, path, signal, message),
    gcTime: 0, staleTime: 0, retry: false,
  });
  async function readBlob(signal: AbortSignal) {
    if (!data) throw new Error("File unavailable.");
    const blob = await api.downloadTaskFile(taskId, path, data.revision, signal, message);
    signal.throwIfAborted();
    if (blob.size !== data.size) throw new Error("The download was incomplete. Please try again.");
    return blob;
  }
  const preview = useQuery({
    queryKey: [...clientReadKeys.all, "task-pdf", taskId, path, message, data?.revision],
    enabled: !!data?.pdf, queryFn: ({ signal }) => readBlob(signal),
    gcTime: 0, staleTime: Infinity, retry: false,
  });
  async function download(signal: AbortSignal) {
    if (!data) throw new Error("File unavailable.");
    const blob = preview.data ?? await readBlob(signal);
    signal.throwIfAborted();
    downloadBlob(blob, data.name);
  }
  return { data, error, isFetching, refetch, download, preview };
}
