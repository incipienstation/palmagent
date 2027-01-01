import { useContext, type ReactNode } from "react";
import { attachmentUrl, messageCaption, type Attachment as StoredAttachment, type InputAttachment } from "@palmagent/shared";
import { Message } from "@/design-system/product/Message";
import { attachmentPreviewUrl } from "@/images";
import { Attachment } from "@/design-system/product/Attachment";
import { SkillChips } from "@/components/SkillChips";
import { Markdown } from "./Markdown";
import { ImageTaskContext } from "@/components/ImagePreview";

export function UserBubble({ pinky, text, authoredText, imageOnly, meta, skills, attachments, images, onImageLoad }: {
  pinky?: boolean; text: string; authoredText?: boolean; imageOnly?: boolean; meta?: string; skills?: import("@palmagent/shared").SkillSelection[]; attachments?: StoredAttachment[]; images?: InputAttachment[]; onImageLoad?: () => void;
}) {
  const taskId = useContext(ImageTaskContext);
  const items = attachments?.length ? (taskId ? attachments : []) : images ?? [];
  const photosOnly = items.length > 0 && items.every(item => !item.file && !item.video);
  const tiled = photosOnly && items.length > 1;
  const landscapePair = items.length === 2 && items.every(item => item.width && item.height && item.width > item.height);
  const caption = messageCaption({ text, authoredText, imageOnly, skills, images, attachments });
  const bySlot = items.map((item, index) => item.file || item.video ? undefined : {
    src: "id" in item ? attachmentUrl(taskId!, item.id) : attachmentPreviewUrl(item),
    label: `Attached image ${index + 1}`,
  });
  const photos = bySlot.filter(photo => photo !== undefined);
  const previews = items.map((item, index) => {
    const stored = "id" in item;
    const key = stored ? `${item.id}-${index}` : index;
    if (item.file) return <Attachment kind="file" key={key} name={item.file.name}
      size={stored ? item.size : undefined} href={stored && taskId ? attachmentUrl(taskId, item.id) : undefined} />;
    if (item.video) {
      const src = stored ? attachmentUrl(taskId!, item.id) : attachmentPreviewUrl(item);
      const poster = stored ? attachmentUrl(taskId!, item.video.frames[0].id) : attachmentPreviewUrl(item.video.frames[0].image);
      return <Attachment kind="video" key={key} src={src} poster={poster} label={`Attached video ${index + 1}`} onLoad={onImageLoad} />;
    }
    // A submitted photo keeps its slot when the server assigns its attachment ID.
    const photo = bySlot[index]!;
    return <Attachment kind="image" key={index} localUpload={!stored} src={photo.src} label={photo.label} width={item.width} height={item.height}
      gallery={photos.length > 1 ? photos : undefined}
      layout={tiled ? "tile" : photosOnly ? "single" : "inline"} onLoad={onImageLoad} />;
  });
  return <Message author="user" pinky={pinky} meta={meta} photosOnly={photosOnly} landscapePair={landscapePair}
    skills={!!skills?.length && <SkillChips skills={skills} />} attachments={previews}>
    {caption}
  </Message>;
}

export function AssistantMessage({ text, streaming, children, generatedImages }: { text: string; streaming?: boolean; children?: ReactNode; generatedImages?: { path: string; key: number }[] }) {
  return <Message author="assistant" actions={children}>
    <Markdown streaming={streaming} generatedImages={generatedImages} caret>{text}</Markdown>
  </Message>;
}
