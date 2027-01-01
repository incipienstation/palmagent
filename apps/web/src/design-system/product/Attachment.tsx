import { ImagePreview } from "@/components/ImagePreview";
import type { ImageGroup } from "@/components/ImageViewerContent";
import { VideoPreview } from "@/components/VideoPreview";
import type { ReactNode } from "react";
import { Download, FileText, X } from "lucide-react";
import { Button, IconButton } from "@/shared/ui/button";

export function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KiB`;
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MiB`;
  return `${(size / 1024 ** 3).toFixed(1)} GiB`;
}

function FileAttachment({ name, size, href }: { name: string; size?: number; href?: string }) {
  const content = <><FileText aria-hidden data-icon="inline-start" className="shrink-0" />
    <span className="flex min-w-0 flex-col text-left">
      <span className="truncate" title={name}>{name}</span>
      {size !== undefined && <span className="text-xs text-muted-foreground">{formatFileSize(size)}</span>}
    </span>
  </>;
  return href ? <Button asChild variant="outline" className="h-auto max-w-full py-2">
    <a href={href} download={name} aria-label={`Download ${name}`}>{content}<Download data-icon="inline-end" /></a>
  </Button> : <span className="inline-flex min-h-16 min-w-0 max-w-60 items-center gap-2 rounded-xl border border-input px-3 text-sm">{content}</span>;
}

type Preview =
  | { kind: "file"; name: string; href?: string; size?: number }
  | { kind: "video"; src: string; poster?: string; label: string; draft?: boolean; onLoad?(): void }
  | { kind: "image"; src: string; label: string; draft?: boolean; localUpload?: boolean;
      gallery?: ImageGroup; width?: number; height?: number; layout?: "inline" | "single" | "tile"; onLoad?(): void };

// The screen resolves local and stored URLs. Keep the same viewer mounted
// while the server assigns the attachment ID to a submitted photo.
export function Attachment(props: Preview) {
  if (props.kind === "file") return <FileAttachment name={props.name} size={props.size} href={props.href} />;
  if (props.kind === "video") return <VideoPreview src={props.src} poster={props.poster} label={props.label}
    compact={props.draft} onLoad={props.onLoad} />;
  if (props.draft) return <img className="composer-thumbnail size-20 rounded-2xl border border-border/60 bg-muted object-cover @min-[30rem]/conversation:size-24" src={props.src} alt={props.label} />;
  return <ImagePreview src={props.src} alt={props.label} width={props.width} height={props.height}
    layout={props.layout} gallery={props.gallery} onLoad={props.onLoad} localUpload={props.localUpload} />;
}

// Keep the remove button at the edge of even the smallest preview.
export function DraftAttachment({ children, removeLabel, disabled, onRemove }: {
  children: ReactNode; removeLabel: string; disabled?: boolean; onRemove(): void;
}) {
  return <span className="relative inline-flex shrink-0 pr-2 pt-2">
    {children}
    <IconButton variant="secondary" size="sm" aria-label={removeLabel} disabled={disabled} onClick={onRemove}
      className="absolute top-0 right-0 size-6 rounded-full border-border bg-background shadow-xs after:absolute after:-inset-2.5 hover:bg-muted">
      <X />
    </IconButton>
  </span>;
}
