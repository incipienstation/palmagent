import { Feedback } from "@/design-system/patterns/Feedback";
import { OverlayHeader } from "@/design-system/patterns/OverlayHeader";
import { useReadError } from "@/hooks/useReadError";
import { DownloadIcon, XIcon } from "lucide-react";
import { useTaskFile } from "../hooks/useTaskFile";
import { formatFileSize } from "@/design-system/product/Attachment";
import { CodeBlock } from "./CodeBlock";
import { Button } from "./ui/button";
import { DialogClose, DialogContent, DialogTitle } from "./ui/dialog";

function fileType(name: string) {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toUpperCase();
  if (extension === "PDF") return "PDF document";
  if (extension === "DOC" || extension === "DOCX") return "Word document";
  return extension ? `${extension} file` : "File";
}

type FileReference = { taskId: string; path: string; line?: number };

function FileContents({ taskId, path, line }: FileReference) {
  const { data, error, isFetching, refetch, download, downloading, failure } = useTaskFile(taskId, path);
  const readError = useReadError({ error, isFetching });
  const title = path + (line ? `:${line}` : "");
  const close = <DialogClose asChild>
    <Button type="button" variant="ghost" size={data?.text ? "icon-xs" : "icon-lg"} aria-label="Close" title="Close"><XIcon /></Button>
  </DialogClose>;

  const label = downloading ? "Downloading…" : "Download file";
  const action = <Button type="button" onClick={download} pending={downloading}
    variant={data?.text ? "ghost" : "default"} size={data?.text ? "icon-xs" : "default"}
    className="self-end" title={label} aria-label={label}>
    <DownloadIcon data-icon="inline-start" />{!data?.text && "Download file"}
  </Button>;
  const downloadError = failure && <Feedback state="error">{failure}</Feedback>;
  const recovery = readError && <Feedback state="error" retry={{ busy: isFetching, onRetry: () => void refetch() }}>{readError}</Feedback>;
  if (data?.text) {
    const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
    return <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      {recovery}
      <CodeBlock source={data.text} filename={path} language={language} filePreview={{ line, close, downloadAction: action }} />
      {downloadError}
    </>;
  }

  return <div className="flex flex-col gap-3 p-4">
    <OverlayHeader title={<DialogTitle className="line-clamp-2" title={title}>{data?.name ?? title}</DialogTitle>} close={close} />
    {recovery}
    {data ? <>
      <p className="text-muted-foreground">{fileType(data.name)} · {formatFileSize(data.size)}</p>
      {data.size === 0 && <p>This file is empty.</p>}
      {action}
      {downloadError}
    </> : !readError && <Feedback state="pending">Loading file…</Feedback>}
  </div>;
}

export function TaskFileViewer(props: FileReference) {
  return <DialogContent aria-describedby={undefined} showClose={false} className="has-data-[code-block]:max-w-6xl has-data-[code-block]:max-sm:w-full has-data-[code-block]:max-sm:max-h-[calc(var(--app-height,100dvh)-var(--safe-top)-var(--safe-bottom))] gap-0 p-0 sm:p-0">
    <FileContents {...props} />
  </DialogContent>;
}
