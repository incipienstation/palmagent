import type { ReactNode } from "react";
import { FileCodeIcon, WrapTextIcon } from "lucide-react";
import { ActionFeedbackArea, CopyButton, DownloadButton } from "@/design-system/patterns/TransferActions";
import { ViewerHeader } from "@/design-system/patterns/ContentViewer";
import { downloadBlob } from "../download-blob";
import { IconButton } from "./ui/button";
import { CodeBlockActions, CodeBlockHeader, CodeBlockTitle } from "./ui/code-block";

type ToolbarProps = {
  source: string;
  viewerTitle?: string;
  downloadAction?: ReactNode;
  filename?: string;
  language?: string;
  wrap: boolean;
  onWrap: () => void;
  children?: ReactNode;
};

export function CodeBlockToolbar({ source, viewerTitle, filename, language, wrap, onWrap, downloadAction, children }: ToolbarProps) {
  const size = viewerTitle ? "icon-lg" : "icon-sm";
  const title = filename || language || "Code";

  function download() {
    const extension = language && /^\w+$/.test(language) ? language : "txt";
    const name = filename?.split(/[\\/]/).pop() || `snippet.${extension}`;
    downloadBlob(new Blob([source], { type: "text/plain;charset=utf-8" }), name);
  }

  const actions = <>
    <IconButton size={viewerTitle ? "lg" : "sm"} aria-label="Wrap lines" title="Wrap lines"
      aria-pressed={wrap} className="aria-pressed:bg-accent aria-pressed:text-accent-foreground" onClick={onWrap}><WrapTextIcon /></IconButton>
    {downloadAction ?? <DownloadButton label="Download code" size={size} download={download} />}
    <CopyButton label="Copy code" size={size} value={source} copiedLabel="Code copied"
      failure="Couldn’t copy. Select the code to copy it manually." />
    {children}
  </>;
  if (viewerTitle) return <div data-slot="code-block-header" className="shrink-0">
    <ViewerHeader file={!!filename} title={viewerTitle} actions={actions} />
  </div>;
  return <ActionFeedbackArea>
    <CodeBlockHeader>
      <CodeBlockTitle title={title}><FileCodeIcon />{title}</CodeBlockTitle>
      <CodeBlockActions>{actions}</CodeBlockActions>
    </CodeBlockHeader>
  </ActionFeedbackArea>;
}
