import { useEffect, useRef, useState } from "react";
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
  const request = useRef<AbortController | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => () => request.current?.abort(), []);
  async function download() {
    if (!data || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDownloading(true);
    setFailure("");
    try {
      const blob = await api.downloadTaskFile(taskId, path, data.revision, controller.signal);
      controller.signal.throwIfAborted();
      if (blob.size !== data.size) throw new Error("The download was incomplete. Please try again.");
      downloadBlob(blob, data.name);
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof Error ? error.message : "Could not download this file.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }
  return { data, error, isFetching, refetch, download, downloading, failure };
}
