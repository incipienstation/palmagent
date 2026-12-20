import { useEffect, useState, type ComponentType } from "react";
import { cjk } from "@streamdown/cjk";
import { Streamdown, type Components, type PluginConfig } from "streamdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/CodeBlock";
import { ScrollArea } from "@/components/ui/scroll-area";
import { markdownUrlTransform } from "@/image-source";
import { linkedImagePreviews } from "@/linked-image-previews";
import { visualizeMarkers } from "@/visualize-markers";
import { Divider } from "../primitives/Divider";
import { Text } from "../primitives/layout";

// Build the component map once per host so completed streaming blocks stay memoized.
export function replyComponents({ Diagram, Preview }: {
  Diagram?: ComponentType<{ source: string }>;
  Preview?: ComponentType<{ path: string }>;
} = {}) {
  return {
    h1: ({ children }) => <Text asChild variant="page" tone="strong" weight="semibold" className="mt-6 mb-2 text-balance"><h1>{children}</h1></Text>,
    h2: ({ children }) => <Text asChild variant="title" tone="strong" weight="semibold" className="mt-6 mb-2 text-balance tracking-tight"><h2>{children}</h2></Text>,
    h3: ({ children }) => <Text asChild variant="heading" tone="strong" weight="semibold" className="mt-6 mb-2"><h3>{children}</h3></Text>,
    h4: ({ children }) => <Text asChild variant="reading" tone="strong" weight="semibold" className="mt-5 mb-2"><h4>{children}</h4></Text>,
    h5: ({ children }) => <Text asChild variant="caption" tone="strong" weight="semibold" className="mt-2 mb-1"><h5>{children}</h5></Text>,
    h6: ({ children }) => <Text asChild variant="caption" tone="muted" weight="semibold" className="mt-2 mb-1"><h6>{children}</h6></Text>,
    p: ({ children, node }) => Preview && typeof node?.properties.visualizePath === "string"
      ? <Preview path={node.properties.visualizePath} />
      : <p className="my-3 leading-relaxed">{children}</p>,
    strong: ({ children }) => <strong className="font-semibold text-strong">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    ul: ({ children }) => <ul className="my-2 list-disc space-y-1.5 pl-6 marker:text-muted-foreground">{children}</ul>,
    ol: ({ children }) => <ol className="my-2 list-decimal space-y-1.5 pl-6 marker:text-muted-foreground">{children}</ol>,
    li: ({ children }) => <li className="leading-relaxed [&>ul]:mt-1 [&>ol]:mt-1">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className="my-4 border-l-2 border-border pl-3 text-muted-foreground [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</blockquote>
    ),
    hr: () => <Divider decorative={false} className="my-5" />,
    // Keep identifiers together when they fit, even at the end of a line.
    // An identifier wider than a paragraph can still break inside its own box.
    code: ({ children }) => (
      <Text asChild variant="code" tone="strong" className="inline-block max-w-full rounded bg-muted px-1 align-baseline wrap-anywhere">
        <code>{children}</code>
      </Text>
    ),
    pre: ({ children, node }) => {
      const code = node?.children[0];
      if (code?.type === "element" && code.tagName === "code") {
        const source = code.children.map(child => child.type === "text" ? child.value : "").join("");
        const language = Array.isArray(code.properties.className)
          ? code.properties.className.find(value => typeof value === "string" && value.startsWith("language-"))?.toString().slice(9) : undefined;
        if (Diagram && language === "mermaid") return <Diagram source={source} />;
        const meta = typeof code.data?.meta === "string" ? code.data.meta : "";
        const filename = /(?:^|\s)(?:title|filename)="([^"]+)"/.exec(meta)?.[1];
        return <CodeBlock source={source} language={language} filename={filename} />;
      }
      return <ScrollArea orientation="horizontal" className="my-2 rounded-md bg-muted" contentClassName="w-max min-w-full" viewportProps={{ tabIndex: 0, "aria-label": "Code" }}>
        <Text asChild variant="code" tone="strong" className="p-3 [&>code]:bg-transparent [&>code]:p-0">
          <pre>{children}</pre>
        </Text>
      </ScrollArea>;
    },
    // Let words determine each column's minimum. Only the table scrolls when
    // a code identifier or an unbroken value cannot fit in the reading column.
    table: ({ children }) => (
      <ScrollArea orientation="horizontal" type="auto" className="my-4 @container/table [--scrollbar-size:0.375rem]"
        viewportProps={{ tabIndex: 0, "aria-label": "Table", className: "scroll-fade-x" }}>
        <Text asChild variant="detail">
          <table className="w-full border-collapse break-keep [overflow-wrap:normal] [&_tr>:not(:first-child)]:pl-4 @max-[20rem]/table:[&_tr>:not(:first-child)]:pl-3 [&_code]:whitespace-nowrap [&_code]:bg-transparent [&_code]:px-0">
            {children}
          </table>
        </Text>
      </ScrollArea>
    ),
    thead: ({ children }) => <thead className="text-muted-foreground">{children}</thead>,
    th: ({ children }) => (
      <th scope="col" className="border-b border-border py-2 text-left align-bottom font-medium">{children}</th>
    ),
    td: ({ children }) => <td className="border-b border-border/60 py-2.5 align-top">{children}</td>,
  } satisfies Components;
}

const defaults = replyComponents();

// Stable plugin lists keep completed streaming blocks memoized. Raw HTML remains
// literal text and all URLs still pass through Palmagent's protocol policy.
const STREAMDOWN_PLUGINS: PluginConfig = { cjk };
const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS = [visualizeMarkers, linkedImagePreviews];
// Static messages render as one document; streaming block segmentation is unused.
const staticDocument = (markdown: string) => [markdown];

// Lazy-load KaTeX + @streamdown/math on first math syntax so the main app chunk stays lean.
const MATH_FENCE = /(?:^|\n)[ \t]*(?:`{3,}|~{3,})[ \t]*math(?:[ \t\r]|$)/;
let mathPlugins: PluginConfig | undefined;
let mathPluginsPending: Promise<PluginConfig> | undefined;

function hasMathSyntax(markdown: string) {
  return markdown.includes("$$") || MATH_FENCE.test(markdown);
}

function loadMathPlugins(): Promise<PluginConfig> {
  if (mathPlugins) return Promise.resolve(mathPlugins);
  mathPluginsPending ??= import("@/math-plugin").then(({ math }) => {
    mathPlugins = { cjk, math };
    return mathPlugins;
  }).catch(error => {
    mathPluginsPending = undefined;
    throw error;
  });
  return mathPluginsPending;
}

export function ReplyMarkdown({ children, streaming = false, caret = false, components = defaults }: {
  children: string; streaming?: boolean; caret?: boolean; components?: Components;
}) {
  const [plugins, setPlugins] = useState<PluginConfig>(() => mathPlugins ?? STREAMDOWN_PLUGINS);
  const needsMath = plugins === STREAMDOWN_PLUGINS && hasMathSyntax(children);
  useEffect(() => {
    if (!needsMath) return;
    let active = true;
    void loadMathPlugins().then(loaded => {
      if (active) setPlugins(loaded);
    }).catch(() => { /* Math source remains readable when the chunk is unavailable. */ });
    return () => { active = false; };
  }, [needsMath]);

  return <Streamdown
    mode={streaming ? "streaming" : "static"}
    isAnimating={streaming}
    parseIncompleteMarkdown={streaming}
    parseMarkdownIntoBlocksFn={streaming ? undefined : staticDocument}
    caret={caret && streaming ? "block" : undefined}
    plugins={plugins}
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    urlTransform={markdownUrlTransform}
    components={components}
    controls={false}
    className="min-w-0 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_:is(h1,h2,h3,h4)+p]:mt-2"
  >{children}</Streamdown>;
}
