import { ContentViewer, ViewerHeader } from "@/design-system/patterns/ContentViewer";
import { conversationApiPath } from "@palmagent/shared";
import { Spinner } from "@/components/ui/spinner";
import { useContext, useState } from "react";
import { Maximize } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogTrigger } from "./ui/dialog";
import { ImageTaskContext } from "./ImagePreview";

function VisualizationFrame({ src, name, preview = false }: { src: string; name: string; preview?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return <div className={preview ? "relative h-64" : "relative min-h-0 flex-1"}>
    {!loaded && <span role="status" aria-label="Loading visualization" className="pointer-events-none absolute inset-0 grid place-items-center text-muted-foreground"><Spinner /></span>}
    <iframe src={src} title={name} sandbox="allow-scripts" referrerPolicy="no-referrer"
      loading={preview ? "lazy" : undefined} inert={preview} tabIndex={preview ? -1 : undefined}
      onLoad={() => setLoaded(true)} className={preview ? "pointer-events-none block size-full" : "block size-full"} />
  </div>;
}

function visualizationSource(taskId: string, path: string, message?: number) {
  const params = new URLSearchParams({ path });
  if (message !== undefined && message > 0) params.set("message", String(message));
  return `${conversationApiPath(taskId)}/visualization?${params}`;
}

export function VisualizationViewer({ taskId, path, message }: { taskId: string; path: string; message?: number }) {
  const src = visualizationSource(taskId, path, message);
  const name = path.split("/").at(-1) || "Visualization";
  return <ContentViewer variant="media">
    <ViewerHeader title={name} />
    <VisualizationFrame key={src} src={src} name={name} />
  </ContentViewer>;
}

export function VisualizationPreview({ path }: { path: string }) {
  const taskId = useContext(ImageTaskContext);
  if (!taskId) return <p role="status">Visualization unavailable for this task.</p>;
  const src = visualizationSource(taskId, path);
  const name = path.split("/").at(-1) || "Visualization";
  return <Dialog>
    <div className="relative my-2 overflow-hidden rounded-md border border-border">
      <VisualizationFrame key={src} src={src} name={name} preview />
      <DialogTrigger asChild>
        <Button type="button" variant="floating" size="icon-lg" aria-label={`Open visualization: ${name}`}
          className="absolute top-1 right-1"><Maximize /></Button>
      </DialogTrigger>
    </div>
    <VisualizationViewer taskId={taskId} path={path} />
  </Dialog>;
}
