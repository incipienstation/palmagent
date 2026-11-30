import { XIcon } from "lucide-react";
import { useTaskFile } from "../hooks/useTaskFile";
import { CodeBlock } from "./CodeBlock";
import { Button } from "./ui/button";
import { DialogClose, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

type FileReference = { taskId: string; path: string; line?: number };

function FileContents({ taskId, path, line }: FileReference) {
  const { data, error } = useTaskFile(taskId, path);
  const title = path + (line ? `:${line}` : "");
  const close = <DialogClose asChild>
    <Button type="button" variant="ghost" size="icon-xs" aria-label="Close" title="Close"><XIcon /></Button>
  </DialogClose>;

  if (data?.text && !error) {
    const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
    return <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <CodeBlock source={data.text} filename={path} language={language} filePreview={{ line, close }} />
    </>;
  }

  return <div className="p-4">
    <DialogHeader className="flex-row items-start justify-between">
      <DialogTitle className="break-all">{title}</DialogTitle>{close}
    </DialogHeader>
    {error ? <p role="alert">{error.message}</p>
      : <p role="status">{data ? "This file is empty." : "Loading file…"}</p>}
  </div>;
}

export function TaskFileViewer(props: FileReference) {
  return <DialogContent aria-describedby={undefined} showClose={false} className="max-w-4xl gap-0 p-0 sm:p-0">
    <FileContents {...props} />
  </DialogContent>;
}
