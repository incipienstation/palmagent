import type { AgentEvent, ImageAttachment } from "@palmagent/shared";
import { dataUrlImage, rasterImage } from "../../../../kernel/raster-image.js";
export { rasterImage, rasterMediaType, MAX_IMAGE_BYTES } from "../../../../kernel/raster-image.js";

// Only recognized structured content blocks. Never read a path from model output.
// Remove image bodies from verbose text while emitting a bounded gallery.
export function extractOutputImages(payload: unknown): { payload: unknown; images: ImageAttachment[] } {
  const images: ImageAttachment[] = [];
  let visited = 0;
  function visit(value: unknown, depth: number): unknown {
    if (++visited > 20_000 || depth > 20) return "[output truncated]";
    if (Array.isArray(value)) return value.map((v) => visit(v, depth + 1));
    if (!value || typeof value !== "object") return value;
    const block = value as Record<string, unknown>;
    if (block.type === "image" || block.type === "input_image") {
      const source = block.source as Record<string, unknown> | undefined;
      const img = block.type === "input_image" ? dataUrlImage(block.image_url)
        : rasterImage(source?.type === "base64" ? source.media_type : block.mimeType, source?.type === "base64" ? source.data : block.data);
      if (img && images.length < 4) images.push(img);
      return { type: "image", text: img ? "Image output" : "Unsupported image output" };
    }
    return Object.fromEntries(Object.entries(block).map(([key, value]) => [key, visit(value, depth + 1)]));
  }
  return { payload: visit(payload, 0), images };
}

/** Preserve explicit tool correlation when extracted images become separate events. */
export function toolImagePayload(image: ImageAttachment, event: Pick<AgentEvent, "kind" | "payload">): ImageAttachment & { tool_use_id?: string } {
  if (event.kind !== "tool_call" && event.kind !== "tool_result") return image;
  const value = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
  const id = value.tool_use_id ?? value.id;
  return { ...image, ...(typeof id === "string" ? { tool_use_id: id } : {}) };
}
