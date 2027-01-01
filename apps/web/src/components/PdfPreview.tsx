import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { IconButton } from "@/shared/ui/button";

// Only render pixels. The PDF never becomes a same-origin browser document.
export function PdfPreview({ blob }: { blob: Blob }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let closed = false;
    let task: PDFDocumentLoadingTask | undefined;
    void Promise.all([import("pdfjs-dist"), blob.arrayBuffer()]).then(async ([lib, data]) => {
      if (closed) return;
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
      task = lib.getDocument({ data, useWasm: false });
      const doc = await task.promise;
      if (!closed) setPdf(doc);
    }).catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; void task?.destroy(); };
  }, [blob]);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !target) return;
    let closed = false;
    let render: RenderTask | undefined;
    setReady(false);
    target.parentElement?.scrollTo(0, 0);
    void pdf.getPage(page).then(async sheet => {
      if (closed) return;
      const { width, height } = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(2400 / width, 4096 / height) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = sheet.render({ canvas: target, viewport });
      await render.promise;
      if (!closed) setReady(true);
    }).catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; render?.cancel(); };
  }, [pdf, page]);

  if (failed) return <Feedback state="error">PDF preview unavailable. You can still download the file.</Feedback>;
  return <div data-pdf-preview="" className="flex min-h-0 flex-1 flex-col">
    {pdf && <div className="flex shrink-0 items-center justify-center gap-1 border-b">
      {pdf.numPages > 1 && <>
        <IconButton aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft /></IconButton>
        <span aria-live="polite" className="text-sm tabular-nums">{page} / {pdf.numPages}</span>
        <IconButton aria-label="Next page" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}><ChevronRight /></IconButton>
      </>}
      <IconButton aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}><ZoomOut /></IconButton>
      <span className="text-sm tabular-nums">{zoom * 100}%</span>
      <IconButton aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}><ZoomIn /></IconButton>
    </div>}
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-muted p-2" tabIndex={0}>
      {!ready && <Feedback state="pending">Rendering PDF…</Feedback>}
      <canvas key={page} ref={canvas} hidden={!ready} role="img" aria-label={`PDF page ${page}`}
        className="h-auto max-w-none" style={{ width: zoom * 100 + "%" }} />
    </div>
  </div>;
}
