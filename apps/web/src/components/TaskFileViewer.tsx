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

  const downloadUrl = data && `/api/tasks/${encodeURIComponent(taskId)}/file-download?${new URLSearchParams({ path, revision: data.revision })}`;
  if (data?.text && downloadUrl && !error) {
    const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
    return <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <CodeBlock source={data.text} filename={path} language={language} filePreview={{ line, close, downloadUrl }} />
    </>;
  }

  return <div className="flex flex-col gap-3 p-4">
    <DialogHeader className="flex-row items-start justify-between">
      <DialogTitle className="break-all">{data?.name ?? title}</DialogTitle>{close}
    </DialogHeader>
    {error ? <p role="alert">{error.message}</p> : data && downloadUrl ? <>
      <p className="text-muted-foreground">{fileType(data.name)} · {formatFileSize(data.size)}</p>
      {data.size === 0 && <p>This file is empty.</p>}
      <Button asChild className="self-end">
        <a href={downloadUrl} download={data.name}><DownloadIcon data-icon="inline-start" />Download file</a>
      </Button>
    </> : <p role="status">Loading file…</p>}
  </div>;
}

export function TaskFileViewer(props: FileReference) {
  return <DialogContent aria-describedby={undefined} showClose={false} className="has-data-[code-block]:max-w-4xl gap-0 p-0 sm:p-0">
    <FileContents {...props} />
  </DialogContent>;
}
