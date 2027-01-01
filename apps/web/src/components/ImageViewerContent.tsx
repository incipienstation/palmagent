import { Feedback } from "@/shared/ui/patterns/Feedback";
import { ContentViewer, ViewerControls, ViewerHeader } from "@/shared/ui/patterns/ContentViewer";
import { DownloadButton } from "@/shared/ui/patterns/TransferActions";
import { lazy, Suspense, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { downloadImage, isRemoteImage } from "../image-download";
import { IconButton } from "@/shared/ui/button";

const ZoomableImage = lazy(() => import("./ZoomableImage"));

type ImageViewerProps = {
  src: string; label: string; kind: "image" | "diagram"; onError?: () => void;
};

export type ImageGroup = readonly { src: string; label: string }[];

export function ImageViewerContent(props: ImageViewerProps & { gallery?: ImageGroup }) {
  return <ContentViewer><ImageGallery {...props} /></ContentViewer>;
}

// Selection lives inside the dialog. Reopening starts at the tapped tile,
// and switching pages resets zoom without moving focus out of the controls.
function ImageGallery({ gallery, ...initial }: ImageViewerProps & { gallery?: ImageGroup }) {
  const [selection, select] = useState(initial.label);
  const index = gallery?.findIndex(image => image.label === selection) ?? -1;
  if (!gallery || gallery.length < 2 || index < 0) return <ImageViewerBody key={initial.src} {...initial} />;
  const current = selection === initial.label ? initial : gallery[index];
  const go = (delta: number) => select(gallery[(index + delta + gallery.length) % gallery.length].label);
  return <>
    <ImageViewerBody key={current.label} kind="image" src={current.src} label={current.label} />
    <ViewerControls label="Gallery" className="gap-3 py-1">
      <IconButton aria-label="Previous image" onClick={() => go(-1)}><ChevronLeft /></IconButton>
      <span aria-live="polite" className="text-sm tabular-nums text-muted-foreground">{index + 1} / {gallery.length}</span>
      <IconButton aria-label="Next image" onClick={() => go(1)}><ChevronRight /></IconButton>
    </ViewerControls>
  </>;
}

function ImageViewerBody({ src, label, kind, onError }: ImageViewerProps) {
  const [failed, setFailed] = useState(false);
  return <>
    <ViewerHeader title={label} closeLabel={`Exit ${kind} fullscreen`}
      actions={kind === "image" && (isRemoteImage(src) ? <IconButton asChild aria-label="Open original image">
          <a href={src} target="_blank" rel="noopener noreferrer" title="Open original image"><ExternalLink /></a>
        </IconButton> : <DownloadButton label="Download image" pendingLabel="Downloading image" size="icon-lg"
          failure="Could not download image. Please try again." download={signal => downloadImage(src, signal)} />)} />
    {failed ? <Feedback state="error" blocking>Image unavailable</Feedback> : <Suspense fallback={<Feedback state="pending" className="p-3">Loading viewer…</Feedback>}>
      <ZoomableImage src={src} label={label} kind={kind} onError={onError ?? (() => setFailed(true))} />
    </Suspense>}
  </>;
}
