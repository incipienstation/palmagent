import { createContext, memo, useContext, type ReactNode } from "react";
import type { ExtraProps } from "streamdown";
import { ReplyMarkdown, replyComponents } from "@/design-system/product/ReplyMarkdown";
import { imagePathSource, imageSource, localImagePath, isLocalImageLink, previewSource } from "@/image-source";
import { ImageLinkContext, ImagePreview, ImageTaskContext, ImageMessageContext, ImageWorkspaceContext } from "@/components/ImagePreview";
import { navigate, taskLinkHash } from "@/router";
import { taskFileLink } from "@palmagent/shared";
import { Dialog, DialogTrigger } from "@/shared/ui/dialog";
import { TaskFileViewer } from "./TaskFileViewer";
import { MermaidBlock } from "@/components/MermaidBlock";
import { VisualizationPreview, VisualizationViewer } from "@/components/VisualizationPreview";

const GeneratedImages = createContext<readonly { path: string; key: number }[] | undefined>(undefined);

function useGeneratedImage(src: string | undefined) {
  const images = useContext(GeneratedImages);
  const path = src && images?.length ? localImagePath(imageSource(src)) : undefined;
  const workspace = useContext(ImageWorkspaceContext);
  const absolute = path && workspace && src && isLocalImageLink(src) && !path.startsWith("/")
    ? workspace.replace(/\/$/, "") + "/" + path.replace(/^(?:\.\/)+/, "") : path;
  return images?.find(image => image.path === absolute);
}

function MarkdownImage({ src, alt, title, node }: { src?: string; alt?: string; title?: string } & ExtraProps) {
  const generated = useGeneratedImage(src);
  const taskId = useContext(ImageTaskContext);
  if (node?.properties.previewImage === true) {
    if (!taskId || generated) return null;
    return <span className="flex"><ImagePreview src={src} alt={alt} /></span>;
  }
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
      {node?.properties.previewHtml === true
        ? <VisualizationViewer taskId={taskId} path={file.path} message={message} />
        : <TaskFileViewer taskId={taskId} message={message} path={file.path} line={file.line} />}
    </Dialog></ImageLinkContext.Provider>;
  }
  const target = image ? previewSource(generated ? imagePathSource(generated.path) : href, taskId, generated?.key ?? message) : href;
  const taskHash = taskLinkHash(target);
  return <ImageLinkContext.Provider value={true}>
    <a href={target} target={taskHash ? undefined : "_blank"} rel={taskHash ? undefined : "noopener noreferrer"}
      className={className} onClick={taskHash ? event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(taskHash);
      } : undefined}>{children}</a>
  </ImageLinkContext.Provider>;
}

// Keep interactive previews and task navigation in the product. The catalog
// renders the same reply blocks without mounting a task or its providers.
const components = {
  ...replyComponents({ Diagram: MermaidBlock, Preview: VisualizationPreview }),
  img: MarkdownImage,
  a: MarkdownLink,
};

export const Markdown = memo(function Markdown({ generatedImages, ...props }: {
  children: string; streaming?: boolean; caret?: boolean; generatedImages?: { path: string; key: number }[];
}) {
  return <GeneratedImages.Provider value={generatedImages}>
    <ReplyMarkdown {...props} components={components} />
  </GeneratedImages.Provider>;
});
