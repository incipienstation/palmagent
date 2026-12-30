import { conversationApiPath } from "@palmagent/shared";
import { taskFileLink } from "@palmagent/shared";
import { receiptFromImagePath } from "@palmagent/shared";
import { defaultUrlTransform } from "react-markdown";

import { imageSource, isLocalImageLink, localImagePath } from "@palmagent/shared";
export { imageSource, isLocalImageLink, localImagePath };

export function markdownUrlTransform(value: string, key: string): string {
  if (key === "src" || key === "href" && isLocalImageLink(value)) return imageSource(value);
  const safe = defaultUrlTransform(value);
  return key === "href" && !safe ? taskFileLink(value)?.href ?? "" : safe;
}

export function imagePathSource(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function previewSource(value: string, taskId?: string, message?: number): string {
  const safe = imageSource(value);
  if (!safe) return "";
  if (/^(?:https?:\/\/|\/\/|data:)/i.test(safe)) return safe;
  if (!taskId) return "";
  // Only this task's generated attachment endpoint bypasses local-file resolution.
  const attachmentPrefix = `${conversationApiPath(taskId)}/attachments/`;
  if (safe.startsWith(attachmentPrefix) && /^[0-9a-f-]{36}$/.test(safe.slice(attachmentPrefix.length))) return safe;
  const path = localImagePath(safe);
  if (!path) return "";
  const params = new URLSearchParams({ path });
  if (message !== undefined && message > 0) params.set("message", String(message));
  return `${conversationApiPath(taskId)}/image?${params}`;
}

/** Only local attachment endpoints can report archival expiration. */
export function canCheckImageExpiry(src: string): boolean {
  if (/^\/api\/(?:tasks|pinky\/threads)\/[^/]+\/attachments\/[0-9a-f-]{36}$/.test(src)) return true;
  const query = /^\/api\/(?:tasks|pinky\/threads)\/[^/]+\/image\?(.+)$/.exec(src);
  if (!query) return false;
  const params = new URLSearchParams(query[1]);
  return params.has("message") || !!receiptFromImagePath(params.get("path") ?? "");
}

export async function attachmentExpired(src: string, signal: AbortSignal): Promise<boolean> {
  if (!canCheckImageExpiry(src)) return false;
  const response = await fetch(src, { cache: "no-store", signal });
  await response.body?.cancel();
  return response.status === 410;
}
