import { Text } from "@/design-system/primitives/layout";
import { Divider } from "@/design-system/primitives/Divider";
import { ScrollArea } from "./ui/scroll-area";
import { createContext, memo, useContext, useEffect, useState, type ReactNode } from "react";
import { cjk } from "@streamdown/cjk";
import { Streamdown, type Components, type ExtraProps, type PluginConfig } from "streamdown";
import remarkGfm from "remark-gfm";
import { imagePathSource, imageSource, localImagePath, isLocalImageLink, markdownUrlTransform, previewSource } from "../image-source";
import { ImageLinkContext, ImagePreview, ImageTaskContext, ImageMessageContext, ImageWorkspaceContext } from "./ImagePreview";
import { navigate, taskLinkHash } from "../router";
import { taskFileLink } from "../task-file-link";
import { Dialog, DialogTrigger } from "./ui/dialog";
import { TaskFileViewer } from "./TaskFileViewer";
import { MermaidBlock } from "./MermaidBlock";
import { visualizeMarkers } from "../visualize-markers";
import { VisualizationPreview } from "./VisualizationPreview";
import { linkedImagePreviews } from "../linked-image-previews";
import { CodeBlock } from "./CodeBlock";

const GeneratedImages = createContext<readonly { path: string; key: number }[] | undefined>(undefined);

function useGeneratedImage(src: string | undefined) {
  const images = useContext(GeneratedImages);
  const path = src && images?.length ? localImagePath(imageSource(src)) : undefined;
  const workspace = useContext(ImageWorkspaceContext);
  const absolute = path && workspace && src && isLocalImageLink(src) && !path.startsWith("/")
    ? workspace.replace(/\/$/, "") + "/" + path.replace(/^(?:\.\/)+/, "") : path;
  return images?.find(image => image.path === absolute);
}

function MarkdownImage({ src, alt, title }: { src?: string; alt?: string; title?: string } & ExtraProps) {
  const generated = useGeneratedImage(src);
  return generated ? <>{alt}</> : <ImagePreview src={src} alt={alt} title={title} />;
}

function MarkdownLink({ href, children, node }: { href?: string; children?: ReactNode } & ExtraProps) {
  const taskId = useContext(ImageTaskContext);
  const message = useContext(ImageMessageContext);
  const generated = useGeneratedImage(href);
  const image = !!href && !!taskId && isLocalImageLink(href);
  const file = href && taskId && !image ? taskFileLink(href) : undefined;
  const className = "text-primary underline underline-offset-2 [overflow-wrap:anywhere]";
  if (file && taskId) {
    return <ImageLinkContext.Provider value={true}><Dialog>
      <DialogTrigger type="button" className={className + " cursor-pointer text-left"}>{children}</DialogTrigger>
      <TaskFileViewer taskId={taskId} path={file.path} line={file.line} />
    </Dialog></ImageLinkContext.Provider>;
  }
  const target = image ? previewSource(generated ? imagePathSource(generated.path) : href, taskId, generated?.key ?? message) : href;
  const taskHash = taskLinkHash(target);
  return <><ImageLinkContext.Provider value={true}>
    <a href={target} target={taskHash ? undefined : "_blank"} rel={taskHash ? undefined : "noopener noreferrer"}
      className={className} onClick={taskHash ? event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(taskHash);
      } : undefined}>{children}</a>
  </ImageLinkContext.Provider>
    {image && !generated && node?.properties.previewImage === true && <ImagePreview src={href} alt={typeof children === "string" ? children : "Linked image"} />}
  </>;
}

// Element → token-styled renderer for assistant prose — the one place we parse
// markdown (GFM: headings/bold/lists/code/tables). We do NOT enable raw HTML:
// Disable Streamdown’s default raw-HTML plugins so `<Chart>`/`List<T>` show literally
// and a stray `<script>` can never run — XSS-safe with no sanitizer. Every color
// is a design token (text-strong/-primary, bg-muted, border-border) so light + dark
// both Just Work, matching the surrounding event log. Defined at module scope so
// the object identity is stable across renders (keeps the memo below effective).
const COMPONENTS = {
  img: MarkdownImage,
  h1: ({ children }) => <Text asChild variant="title" tone="strong" weight="semibold" className="mt-5 mb-2"><h1>{children}</h1></Text>,
  h2: ({ children }) => <Text asChild variant="heading" tone="strong" weight="semibold" className="mt-5 mb-2"><h2>{children}</h2></Text>,
  h3: ({ children }) => <Text asChild variant="reading" tone="strong" weight="semibold" className="mt-4 mb-2"><h3>{children}</h3></Text>,
  h4: ({ children }) => <Text asChild variant="body" tone="strong" weight="semibold" className="mt-4 mb-2"><h4>{children}</h4></Text>,
  h5: ({ children }) => <Text asChild variant="caption" tone="strong" weight="semibold" className="mt-2 mb-1"><h5>{children}</h5></Text>,
  h6: ({ children }) => <Text asChild variant="caption" tone="muted" weight="semibold" className="mt-2 mb-1"><h6>{children}</h6></Text>,
  p: ({ children, node }) => typeof node?.properties.visualizePath === "string"
    ? <VisualizationPreview path={node.properties.visualizePath} />
    : <p className="my-2 leading-relaxed">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-strong">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: MarkdownLink,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed [&>ul]:mt-1 [&>ol]:mt-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
  ),
  hr: () => <Divider decorative={false} className="my-3" />,
  // Inline code: a quiet pill. Block code is handled by `pre`, which strips this
  // pill chrome off its child `<code>` so a fenced block reads as one slab.
  code: ({ children }) => (
    <Text asChild variant="code" tone="strong" className="rounded bg-muted px-1 py-0.5 wrap-anywhere">
      <code>{children}</code>
    </Text>
  ),
  pre: ({ children, node }) => {
    const code = node?.children[0];
    if (code?.type === "element" && code.tagName === "code") {
      const source = code.children.map(child => child.type === "text" ? child.value : "").join("");
      const language = Array.isArray(code.properties.className)
        ? code.properties.className.find(value => typeof value === "string" && value.startsWith("language-"))?.toString().slice(9) : undefined;
      if (language === "mermaid") return <MermaidBlock source={source} />;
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
  // GFM table: use the shared horizontal scroll area so a wide table scrolls *inside*
  // the pane on a phone, never widening the document (the mobile overflow
  // contract the e2e harness asserts).
  table: ({ children }) => (
    <ScrollArea orientation="horizontal" className="my-3" viewportProps={{ tabIndex: 0, "aria-label": "Table" }}>
      <Text asChild variant="detail"><table className="w-full border-collapse">{children}</table></Text>
    </ScrollArea>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-2 py-1.5 text-left align-bottom font-semibold text-strong first:pl-0 last:pr-0">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border/60 px-2 py-1.5 align-top first:pl-0 last:pr-0">{children}</td>,
} satisfies Components;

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
  mathPluginsPending ??= import("../math-plugin").then(({ math }) => {
    mathPlugins = { cjk, math };
    return mathPlugins;
  }).catch(error => {
    mathPluginsPending = undefined;
    throw error;
  });
  return mathPluginsPending;
}

export const Markdown = memo(function Markdown({ children, streaming = false, caret = false, generatedImages }: {
  children: string; streaming?: boolean; caret?: boolean; generatedImages?: { path: string; key: number }[];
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

  return <GeneratedImages.Provider value={generatedImages}><Streamdown
    mode={streaming ? "streaming" : "static"}
    isAnimating={streaming}
    parseIncompleteMarkdown={streaming}
    parseMarkdownIntoBlocksFn={streaming ? undefined : staticDocument}
    caret={caret && streaming ? "block" : undefined}
    plugins={plugins}
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    urlTransform={markdownUrlTransform}
    components={COMPONENTS}
    controls={false}
    className="min-w-0 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
  >{children}</Streamdown></GeneratedImages.Provider>;
});
