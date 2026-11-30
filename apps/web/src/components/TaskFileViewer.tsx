import { useTaskFile } from "../hooks/useTaskFile";
import { CodeBlock } from "./CodeBlock";
import { DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

type FileReference = { taskId: string; path: string; line?: number };

function FileContents({ taskId, path, line }: FileReference) {
  const { data, error } = useTaskFile(taskId, path);
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p role="status">Loading file…</p>;
  if (!data.text) return <p role="status">This file is empty.</p>;
  const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
  return <CodeBlock source={data.text} language={language} filePreview={{ line }} />;
}

export function TaskFileViewer({ taskId, path, line }: FileReference) {
  return <DialogContent aria-describedby={undefined} className="max-w-4xl">
    <DialogHeader><DialogTitle className="break-all">{path}{line && `:${line}`}</DialogTitle></DialogHeader>
    <FileContents taskId={taskId} path={path} line={line} />
  </DialogContent>;
}
