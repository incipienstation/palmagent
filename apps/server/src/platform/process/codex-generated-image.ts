import type { AgentEventPayloads } from "@palmagent/shared";
import { dataUrlImage, rasterImage } from "../../kernel/raster-image.js";

/** Completed generations have a host file or inline PNG data, depending on the provider version. */
export function codexGeneratedImage(item: { status?: unknown; failure?: unknown; savedPath?: unknown; result?: unknown }): AgentEventPayloads["output_image"] | undefined {
  if (item.status !== "completed" || item.failure) return;
  const path = item.savedPath;
  if (typeof path === "string" && /^\/(?!\/)/.test(path) && path.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(path)) return { source: "message", path };
  const image = dataUrlImage(item.result) ?? rasterImage("image/png", item.result);
  if (image) return { ...image, source: "message" };
}
