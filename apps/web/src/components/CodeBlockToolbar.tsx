import { useEffect, useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, DownloadIcon, FileCodeIcon, WrapTextIcon } from "lucide-react";
import { downloadBlob } from "../download-blob";
import { Button } from "./ui/button";
import { CodeBlockActions, CodeBlockHeader, CodeBlockTitle } from "./ui/code-block";

type ToolbarProps = {
  source: string;
  downloadUrl?: string;
  filename?: string;
  language?: string;
  wrap: boolean;
  onWrap: () => void;
  children?: ReactNode;
};

export function CodeBlockToolbar({ source, filename, language, wrap, onWrap, downloadUrl, children }: ToolbarProps) {
  const [result, setResult] = useState<{ source: string; copied: boolean }>();
  const copied = result?.source === source && result.copied;
  const failed = result?.source === source && !result.copied;
  const title = filename || language || "Code";

  useEffect(() => {
    if (!result?.copied) return;
    const timer = setTimeout(() => setResult(undefined), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setResult({ source, copied: true });
    } catch {
      setResult({ source, copied: false });
    }
  }

  function download() {
    const extension = language && /^\w+$/.test(language) ? language : "txt";
    const name = filename?.split(/[\\/]/).pop() || `snippet.${extension}`;
    downloadBlob(new Blob([source], { type: "text/plain;charset=utf-8" }), name);
  }

  return <>
    <CodeBlockHeader>
      <CodeBlockTitle title={title}><FileCodeIcon />{title}</CodeBlockTitle>
      <CodeBlockActions>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Wrap lines" title="Wrap lines"
          aria-pressed={wrap} className="aria-pressed:bg-accent" onClick={onWrap}><WrapTextIcon /></Button>
        {downloadUrl ? <Button asChild variant="ghost" size="icon-xs">
          <a href={downloadUrl} download aria-label="Download file" title="Download file"><DownloadIcon /></a>
        </Button> : <Button type="button" variant="ghost" size="icon-xs" aria-label="Download code" title="Download code"
          onClick={download}><DownloadIcon /></Button>}
        <Button type="button" variant="ghost" size="icon-xs" aria-label={copied ? "Code copied" : "Copy code"} title="Copy code"
          onClick={copy}>{copied ? <CheckIcon /> : <CopyIcon />}</Button>
        {children}
      </CodeBlockActions>
    </CodeBlockHeader>
    <span role="status" className={failed ? "px-4 pt-2 text-xs" : "sr-only"}>
      {failed ? "Couldn’t copy. Select the code to copy it manually." : copied ? "Copied to clipboard" : ""}
    </span>
  </>;
}
