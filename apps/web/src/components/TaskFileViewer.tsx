import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { downloadBlob } from "../download-blob";
import { Spinner } from "./ui/spinner";
import { DownloadIcon, XIcon } from "lucide-react";
import { useTaskFile } from "../hooks/useTaskFile";
import { formatFileSize } from "./FileAttachment";
import { CodeBlock } from "./CodeBlock";
import { Button } from "./ui/button";
import { DialogClose, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

function fileType(name: string) {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toUpperCase();
  if (extension === "PDF") return "PDF document";
  if (extension === "DOC" || extension === "DOCX") return "Word document";
  return extension ? `${extension} file` : "File";
}

type FileReference = { taskId: string; path: string; line?: number };

function FileContents({ taskId, path, line }: FileReference) {
  const { data, error } = useTaskFile(taskId, path);
  const title = path + (line ? `:${line}` : "");
  const close = <DialogClose asChild>
    <Button type="button" variant="ghost" size="icon-xs" aria-label="Close" title="Close"><XIcon /></Button>
  </DialogClose>;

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
  const label = downloading ? "Downloading…" : "Download file";
  const action = <Button type="button" onClick={download} disabled={downloading} aria-busy={downloading}
    variant={data?.text ? "ghost" : "default"} size={data?.text ? "icon-xs" : "default"}
    className="self-end" title={label} aria-label={label}>
    {downloading ? <Spinner /> : <DownloadIcon data-icon="inline-start" />}{!data?.text && label}
  </Button>;
  const downloadError = failure && <p role="alert" className="px-4 py-2 text-sm text-destructive">{failure}</p>;
  if (data?.text && !error) {
    const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
    return <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <CodeBlock source={data.text} filename={path} language={language} filePreview={{ line, close, downloadAction: action }} />
      {downloadError}
    </>;
  }

  return <div className="flex flex-col gap-3 p-4">
    <DialogHeader className="flex-row items-start justify-between">
      <DialogTitle className="break-all">{data?.name ?? title}</DialogTitle>{close}
    </DialogHeader>
    {error ? <p role="alert">{error.message}</p> : data ? <>
      <p className="text-muted-foreground">{fileType(data.name)} · {formatFileSize(data.size)}</p>
      {data.size === 0 && <p>This file is empty.</p>}
      {action}
      {downloadError}
    </> : <p role="status">Loading file…</p>}
  </div>;
}

export function TaskFileViewer(props: FileReference) {
  return <DialogContent aria-describedby={undefined} showClose={false} className="has-data-[code-block]:max-w-4xl gap-0 p-0 sm:p-0">
    <FileContents {...props} />
  </DialogContent>;
}
