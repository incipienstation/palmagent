import { ScrollArea } from "./ui/scroll-area";
import { INPUT_IMAGE_POLICY } from "@palmagent/shared";
import { useActionState } from "../action-state";
import { beginBrowserWork } from "../update-state";
import { useCallback, useRef, type ClipboardEvent } from "react";
import type { InputAttachment, PinkyLanguage } from "@palmagent/shared";
import { Camera, ImagePlus, Loader2, Plus, X, Video, FilePlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import {
  attachmentPreviewUrl,
  attachmentSize,
  attachmentsWireSize,
  fileToAttachment,
  imageFilesFromClipboard,
  MAX_ATTACHMENTS,
} from "../images";
import { Attachment } from "@/design-system/product/Attachment";

// Leave room for the prompt and JSON envelope before the shared upload cap.
const WIRE_WARN_BYTES = INPUT_IMAGE_POLICY.maxWireBytes * 0.9;

// Shared image-attachment state for a compose box: paste handler (the main
// path — screenshots land on the clipboard), file picker fallback, previews.
export function useImageAttachments(onError: (msg: string) => void, key = `images:${location.hash}`) {
  const [images, setImages] = useActionState<InputAttachment[]>(key, []);
  const [preparing, setPreparing] = useActionState(`${key}:preparing`, false);

  const addFiles = useCallback(
    async (files: File[]) => {
      const finish = beginBrowserWork();
      setPreparing(true);
      try {
        const prepared: InputAttachment[] = [];
        for (const f of files) prepared.push(await fileToAttachment(f));
        setImages((cur) => {
          const next = [...cur, ...prepared];
          if (next.length > MAX_ATTACHMENTS) {
            onError(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
            return cur;
          }
          if (attachmentsWireSize(next) > INPUT_IMAGE_POLICY.maxWireBytes - 100_000) {
            onError("Attachments exceed the upload limit. Remove an attachment or choose a smaller file, then retry.");
            return cur;
          }
          return next;
        });
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
      } finally {
        setPreparing(false);
        finish();
      }
    },
    [onError, setImages, setPreparing],
  );

  // Attach pasted images; plain text pastes fall through untouched.
  const onPaste = useCallback(
    (e: ClipboardEvent<HTMLElement>) => {
      const files = imageFilesFromClipboard(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        void addFiles(files);
      }
    },
    [addFiles],
  );

  const remove = useCallback((i: number) => setImages((cur) => cur.filter((_, j) => j !== i)), [setImages]);
  const clear = useCallback(() => setImages([]), [setImages]);

  return { images, preparing, addFiles, onPaste, remove, clear, setImages };
}

export function AttachmentMenu({ language, open, onOpenChange, disabled, preparing, onAdd, voiceActive, onCancelVoice }: {
  open: boolean; onOpenChange: (open: boolean) => void; disabled?: boolean; preparing?: boolean;
  language?: PinkyLanguage; onAdd: (files: File[]) => void;
  voiceActive?: boolean; onCancelVoice?: () => void;
}) {
  const ko = language === "ko";
  const actionLabel = voiceActive ? (ko ? "음성 입력 취소" : "Cancel voice input")
    : preparing ? (ko ? "첨부 준비 중" : "Preparing attachments") : (ko ? "첨부 추가" : "Add attachments");
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const videos = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) onAdd(files);
  };
  return <>
    <DropdownMenu open={open && !voiceActive} onOpenChange={next => onOpenChange(voiceActive ? false : next)}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-lg" className="shrink-0"
          aria-label={actionLabel} title={actionLabel}
          aria-haspopup={voiceActive ? undefined : "menu"} aria-expanded={voiceActive ? undefined : open}
          disabled={!voiceActive && disabled}
          onClick={() => { if (voiceActive) onCancelVoice?.(); }}>
          <span className={cn("inline-flex transition-transform duration-200 motion-reduce:transition-none", voiceActive && "rotate-45")}>
            {preparing && !voiceActive ? <Loader2 className="motion-safe:animate-spin" /> : <Plus />}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" collisionPadding={12} className="w-56 max-w-[calc(100vw-24px)] rounded-3xl p-2"><DropdownMenuGroup>
        <DropdownMenuItem size="lg" onSelect={() => camera.current?.click()}>
          <Camera /> {ko ? "카메라" : "Camera"}
        </DropdownMenuItem>
        <DropdownMenuItem size="lg" onSelect={() => photos.current?.click()}>
          <ImagePlus /> {ko ? "사진" : "Photos"}
        </DropdownMenuItem>
        <DropdownMenuItem size="lg" onSelect={() => videos.current?.click()}>
          <Video /> {ko ? "동영상" : "Videos"}
        </DropdownMenuItem>
        <DropdownMenuItem size="lg" onSelect={() => files.current?.click()}>
          <FilePlus /> {ko ? "파일" : "Files"}
        </DropdownMenuItem>
      </DropdownMenuGroup></DropdownMenuContent>
    </DropdownMenu>
    <input ref={files} aria-label={ko ? "파일 첨부" : "Attach files"} type="file" multiple hidden disabled={disabled} onChange={pick} />
    <input ref={photos} aria-label={ko ? "사진 첨부" : "Attach photos"} type="file" accept="image/*" multiple hidden disabled={disabled} onChange={pick} />
    <input ref={videos} aria-label={ko ? "동영상 첨부" : "Attach videos"} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" multiple hidden disabled={disabled} onChange={pick} />
    <input ref={camera} aria-label={ko ? "사진 촬영" : "Take a photo"} type="file" accept="image/*" capture="environment" hidden disabled={disabled} onChange={pick} />
  </>;
}

export function AttachmentTray({ language, images, disabled, onRemove }: {
  language?: PinkyLanguage; images: InputAttachment[]; disabled?: boolean; onRemove: (i: number) => void;
}) {
  const ko = language === "ko";
  return <div className="min-w-0 w-full">
    <ScrollArea orientation="horizontal" contentClassName="flex w-max min-w-full gap-2 py-1" viewportProps={{ "aria-label": ko ? "첨부" : "Attachments" }}>
      {images.map((img, i) => <span className={cn("relative inline-flex shrink-0", (img.file || img.video) && "pr-2 pt-2")} key={i}>
        {img.file ? <Attachment kind="file" name={img.file.name} size={attachmentSize(img)} /> : img.video ? <Attachment kind="video" src={attachmentPreviewUrl(img)} poster={attachmentPreviewUrl(img.video.frames[0].image)} label={`attachment ${i + 1}`} draft />
          : <Attachment kind="image" draft src={attachmentPreviewUrl(img)} label={`attachment ${i + 1}`} />}
        <Button type="button" variant="secondary" size="icon-sm" className={cn("absolute rounded-full border-border bg-background shadow-xs hover:bg-muted",
            img.file || img.video ? "top-0 right-0" : "top-1 right-1 size-6 after:absolute after:-inset-2")}
          aria-label={img.file ? `Remove file ${img.file.name}` : `Remove ${img.video ? "video" : "image"} ${i + 1}`} disabled={disabled} onClick={() => onRemove(i)}><X /></Button>
      </span>)}
    </ScrollArea>
    {images.some(image => image.video) && <p className="py-1 text-xs text-muted-foreground">{ko ? "에이전트는 동영상에서 추출한 프레임을 받습니다. 오디오는 포함되지 않습니다." : "Agents receive sampled frames. Audio is not included."}</p>}
    {attachmentsWireSize(images) > WIRE_WARN_BYTES && <p className="py-1 text-xs text-warning">{ko ? "첨부 용량이 업로드 한도에 가까워요." : "Large attachments are close to the upload limit."}</p>}
  </div>;
}
