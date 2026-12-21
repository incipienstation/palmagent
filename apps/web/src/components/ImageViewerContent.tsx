import { Feedback } from "@/design-system/patterns/Feedback";
import { OverlayHeader } from "@/design-system/patterns/OverlayHeader";
import { Spinner } from "@/components/ui/spinner";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ImageGroup } from "./ImagePreview";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from "lucide-react";
import { downloadImage, isRemoteImage } from "../image-download";
import { Button } from "./ui/button";
import { DialogClose, DialogContent, DialogTitle } from "./ui/dialog";

const ZoomableImage = lazy(() => import("./ZoomableImage"));

type ImageViewerProps = {
  src: string; label: string; kind: "image" | "diagram"; onError?: () => void;
};

export function ImageViewerContent(props: ImageViewerProps & { gallery?: ImageGroup }) {
  return <DialogContent showClose={false} aria-describedby={undefined}
    className="top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
    <ImageGallery {...props} />
  </DialogContent>;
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
    <div className="flex shrink-0 items-center justify-center gap-3 py-1">
      <Button type="button" size="icon-lg" variant="ghost" aria-label="Previous image" onClick={() => go(-1)}><ChevronLeft /></Button>
      <span aria-live="polite" className="text-sm tabular-nums text-muted-foreground">{index + 1} / {gallery.length}</span>
      <Button type="button" size="icon-lg" variant="ghost" aria-label="Next image" onClick={() => go(1)}><ChevronRight /></Button>
    </div>
  </>;
}

function ImageViewerBody({ src, label, kind, onError }: ImageViewerProps) {
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDownloading(true);
    setDownloadFailed(false);
    try { await downloadImage(src, controller.signal); }
    catch { if (!controller.signal.aborted) setDownloadFailed(true); }
    finally {
      request.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }
  return <>
    <OverlayHeader className="px-3 py-2"
      title={<DialogTitle className="min-w-0 truncate" title={label}>{label}</DialogTitle>}
      actions={kind === "image" && (isRemoteImage(src) ? <Button asChild variant="ghost" size="icon-lg">
          <a href={src} target="_blank" rel="noopener noreferrer" aria-label="Open original image" title="Open original image"><ExternalLink /></a>
        </Button> : <Button type="button" variant="ghost" size="icon-lg" onClick={() => void download()}
          disabled={downloading} aria-busy={downloading} aria-label={downloading ? "Downloading image" : "Download image"} title={downloading ? "Downloading…" : "Download image"}>{downloading ? <Spinner /> : <Download />}</Button>)}
      close={<DialogClose asChild>
          <Button type="button" variant="ghost" size="icon-lg" aria-label={`Exit ${kind} fullscreen`} title="Close"><X /></Button>
      </DialogClose>}
    />
    {downloadFailed && <p role="alert" className="shrink-0 px-3 py-2 text-sm text-destructive">Could not download image. Please try again.</p>}
    {failed ? <div role="alert" className="m-auto">Image unavailable</div> : <Suspense fallback={<Feedback state="pending" className="p-3">Loading viewer…</Feedback>}>
      <ZoomableImage src={src} label={label} kind={kind} onError={onError ?? (() => setFailed(true))} />
    </Suspense>}
  </>;
}
