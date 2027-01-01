import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { CodeBlock as CodeBlockRoot, CodeBlockContent, CodeBlockLine } from "@/shared/ui/code-block";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { ReadingView } from "@/design-system/product/ReadingView";
import { CodeBlockToolbar } from "./CodeBlockToolbar";

// Bound the numbered DOM for newline-heavy files up to the preview size limit.
const maxNumberedLines = 2000;

type CodeBlockProps = {
  source: string;
  language?: string;
  filename?: string;
  filePreview?: { line?: number; title: string; downloadAction: ReactNode };
};

export const CodeBlock = memo(function CodeBlock({ source, language, filename, filePreview }: CodeBlockProps) {
  const [wrap, setWrap] = useState(false);
  const [Renderer, setRenderer] = useState<typeof import("./CodeHighlight").default>();
  const highlight = !!language && source.length <= 20_000;
  useEffect(() => {
    if (!highlight) return;
    let active = true;
    void import("./CodeHighlight").then(module => {
      if (active) setRenderer(() => module.default);
    }).catch(() => { /* Plain code remains readable when the chunk is unavailable. */ });
    return () => { active = false; };
  }, [highlight]);

  const isFile = !!filePreview;
  const lines = useMemo(() => {
    if (!isFile) return;
    const rows = source.split(/\r\n|\r|\n/);
    if (rows.at(-1) === "") rows.pop();
    return rows;
  }, [isFile, source]);
  const numbered = !!lines && lines.length <= maxNumberedLines;
  const cited = filePreview?.line;
  const scrollToLine = useCallback((element: HTMLElement | null) => {
    element?.scrollIntoView({ block: "center", inline: "nearest" });
  }, []);
  const mark = (content: ReactNode) => <mark ref={scrollToLine} aria-description={`Line ${cited}`}
    className="bg-primary/20 text-foreground">{content || " "}</mark>;
  function fileLine(content: ReactNode, index: number) {
    const selected = index + 1 === cited;
    return <CodeBlockLine key={index} variant={selected ? "highlighted" : "default"}>
      {selected ? mark(content) : content}
    </CodeBlockLine>;
  }

  let content: ReactNode = source;
  if (numbered && lines) {
    content = highlight && Renderer
      ? <Renderer source={lines.join("\n")} language={language!} renderLine={fileLine} />
      : lines.map(fileLine);
  } else if (lines && cited && cited <= lines.length) {
    content = <>{cited > 1 && lines.slice(0, cited - 1).join("\n") + "\n"}
      {mark(lines[cited - 1])}{cited < lines.length && "\n" + lines.slice(cited).join("\n")}{/[\r\n]$/.test(source) && "\n"}</>;
  } else if (!isFile && highlight && Renderer) {
    content = <Renderer source={source} language={language!} />;
  }

  const render = (expanded = false): ReactNode => {
    return <CodeBlockRoot data-code-block className={expanded ? "min-h-0 flex-1 rounded-none bg-background" : "my-3"}>
      <CodeBlockToolbar viewerTitle={expanded ? filePreview?.title || filename || language || "Code" : undefined}
        downloadAction={filePreview?.downloadAction} source={source} filename={filename} language={language} wrap={wrap} onWrap={() => setWrap(!wrap)}>
        {!expanded && <ReadingView kind="code">{render(true)}</ReadingView>}
      </CodeBlockToolbar>
      {lines && cited && cited > lines.length && <p role="status" className="px-4">Line {cited} is past the end of this file ({lines.length} lines).</p>}
      <ScrollArea orientation={expanded ? "both" : "horizontal"} contentClassName={wrap ? "w-full" : "w-max min-w-full"}
        className={expanded ? "flex-1" : undefined}
        viewportProps={{ tabIndex: 0, "aria-label": isFile ? "File contents" : "Code",
          className: wrap ? "[&>div]:w-full [&>div]:table-fixed" : "scroll-fade-x" }}>
        <CodeBlockContent tabIndex={-1} wrap={wrap} lineNumbers={numbered} className="overflow-visible">{content}</CodeBlockContent>
      </ScrollArea>
    </CodeBlockRoot>;
  };
  return render(isFile);
});
