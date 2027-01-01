import { Feedback } from "@/shared/ui/patterns/Feedback";
import { ContentViewer, ViewerHeader } from "@/shared/ui/patterns/ContentViewer";
import { DownloadButton } from "@/shared/ui/patterns/TransferActions";
import { useReadError } from "@/hooks/useReadError";
import { useTaskFile } from "../model/useTaskFile";
import { formatFileSize } from "@/design-system/product/Attachment";
import { PdfPreview } from "@/components/PdfPreview";
import { CodeBlock } from "@/components/CodeBlock";
import { DialogBody } from "@/shared/ui/dialog";

function fileType(name: string) {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toUpperCase();
  if (extension === "PDF") return "PDF document";
  if (extension === "DOC" || extension === "DOCX") return "Word document";
  return extension ? `${extension} file` : "File";
}

type FileReference = { taskId: string; path: string; message?: number; line?: number };

function FileContents({ taskId, path, line, message }: FileReference) {
  const { data, error, isFetching, refetch, download, preview } = useTaskFile(taskId, path, message);
  const readError = useReadError({ error, isFetching });
  const title = path + (line ? `:${line}` : "");
  const action = <DownloadButton label="Download file" size={data?.text || data?.pdf ? "icon-lg" : "default"}
    download={download} failure={error => error instanceof Error ? error.message : "Could not download this file."} />;
  const recovery = readError && <Feedback state="error" retry={{ busy: isFetching, onRetry: () => void refetch() }}>{readError}</Feedback>;
  if (data?.pdf) return <>
    <ViewerHeader file title={data.name} actions={action} />
    {recovery}
    <p className="px-4 pb-1 text-sm text-muted-foreground">PDF document · {formatFileSize(data.size)}</p>
    {preview.data ? <PdfPreview key={data.revision} blob={preview.data} />
      : preview.error ? <Feedback state="error" retry={{ busy: preview.isFetching, onRetry: () => void preview.refetch() }}>{preview.error.message}</Feedback>
      : <Feedback state="pending">Loading PDF…</Feedback>}
  </>;
  if (data?.text) {
    const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
    return <>
      {recovery}
      <CodeBlock source={data.text} filename={path} language={language} filePreview={{ line, title, downloadAction: action }} />
    </>;
  }

  return <>
    <ViewerHeader file title={data?.name ?? title} />
    <DialogBody contentClassName="flex flex-col gap-3 px-4 pb-4">
      {recovery}
      {data ? <>
        <p className="text-muted-foreground">{fileType(data.name)} · {formatFileSize(data.size)}</p>
        {data.size === 0 && <p>This file is empty.</p>}
        {action}
      </> : !readError && <Feedback state="pending">Loading file…</Feedback>}
    </DialogBody>
  </>;
}

export function TaskFileViewer(props: FileReference) {
  return <ContentViewer variant="file"><FileContents {...props} /></ContentViewer>;
}
