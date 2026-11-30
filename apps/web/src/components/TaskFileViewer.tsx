import { useTaskFile } from "../hooks/useTaskFile";
import { CodeBlock } from "./CodeBlock";
import { CodeBlockCopyButton } from "./ui/code-block";
import { DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

type FileReference = { taskId: string; path: string; line?: number };

function FileContents({ taskId, path, line }: FileReference) {
  const { data, error } = useTaskFile(taskId, path);
  const language = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
  let contents;
  if (error) contents = <p role="alert">{error.message}</p>;
  else if (!data) contents = <p role="status">Loading file…</p>;
  else if (!data.text) contents = <p role="status">This file is empty.</p>;
  else contents = <CodeBlock source={data.text} language={language} filePreview={{ line }} />;

  return <>
    <DialogHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-start">
      <DialogTitle className="break-all">{path}{line && `:${line}`}</DialogTitle>
      {!error && data?.text && <CodeBlockCopyButton value={data.text} className="-my-2.5" />}
    </DialogHeader>
    {contents}
  </>;
}

export function TaskFileViewer(props: FileReference) {
  return <DialogContent aria-describedby={undefined} className="max-w-4xl">
    <FileContents {...props} />
  </DialogContent>;
}
