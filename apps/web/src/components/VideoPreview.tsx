import { ContentViewer, ViewerHeader } from "@/shared/ui/patterns/ContentViewer";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { attachmentExpired } from "../image-source";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogTrigger } from "@/shared/ui/dialog";

export function VideoPreview({ src, poster, label = "Attached video", compact = false, onLoad }: {
  src: string; poster?: string; label?: string; compact?: boolean; onLoad?: () => void;
}) {
  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" className={compact ? "relative size-16 overflow-hidden rounded-xl p-0" : "relative my-2 h-auto max-w-full overflow-hidden rounded-lg p-0"} aria-label={`Play video: ${label}`}>
        {poster ? <img src={poster} alt="" className={compact ? "size-16 object-cover" : "max-h-48 max-w-full object-contain"} onLoad={onLoad} onError={onLoad} /> : <span className="p-4">{label}</span>}
        <span className="absolute inset-0 flex items-center justify-center"><span className="rounded-full bg-background/80 p-2"><Play /></span></span>
      </Button>
    </DialogTrigger>
    <ContentViewer variant="media">
      <ViewerHeader title={label} />
      <VideoPlayer src={src} poster={poster} label={label} onLoad={onLoad} />
    </ContentViewer>
  </Dialog>;
}

// Keep errors in the open viewer. The original preview remains the focus
// destination and each new visit starts a fresh playback attempt.
function VideoPlayer({ src, poster, label, onLoad }: {
  src: string; poster?: string; label: string; onLoad?: () => void;
}) {
  const [source, setSource] = useState<string>();
  useEffect(() => {
    if (!src.startsWith("data:")) { setSource(src); return; }
    // Blob URLs allow container sniffing, including MOV in browsers whose data
    // URL media loader rejects the video/quicktime MIME label.
    const comma = src.indexOf(","), data = atob(src.slice(comma + 1));
    const bytes = new Uint8Array(data.length);
    for (let index = 0; index < data.length; index++) bytes[index] = data.charCodeAt(index);
    const url = URL.createObjectURL(new Blob([bytes]));
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [src]);
  const [failed, setFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!failed || !(src.startsWith("/api/tasks/") || src.startsWith("/api/pinky/threads/"))) return;
    const controller = new AbortController();
    void attachmentExpired(src, controller.signal).then(value => {
      if (!controller.signal.aborted) setExpired(value);
    }).catch(() => {});
    return () => controller.abort();
  }, [failed, src]);

  if (failed) return <Feedback state="error" blocking className="flex-1"
    retry={expired ? undefined : { label: "Retry video", busy: false, onRetry: () => setFailed(false) }}>
    {expired ? "Video expired" : "Video unavailable"}
  </Feedback>;
  return <div role="region" aria-label="Video preview" className="flex min-h-0 flex-1 flex-col">
    <video src={source} poster={poster} controls playsInline preload="metadata" aria-label={label}
      className="min-h-0 w-full flex-1 bg-black object-contain" onLoadedMetadata={onLoad} onError={() => { setFailed(true); onLoad?.(); }} />
    <p className="px-4 py-3 text-center text-sm text-muted-foreground">Agents receive sampled frames. Audio is not included.</p>
  </div>;
}
