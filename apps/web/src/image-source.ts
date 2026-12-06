import { conversationApiPath } from "@palmagent/shared";
import { taskFileLink } from "./task-file-link";
import { receiptFromImagePath } from "@palmagent/shared";
import { defaultUrlTransform } from "react-markdown";

// Keep react-markdown’s restrictive URL policy: Streamdown’s default allows
// every URL. Local images use the task-scoped resolver; raw HTML stays escaped.
export function imageSource(value: string): string {
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return "";
  // Sandbox links may name local artifacts. Keep absolute paths only; the task
  // image endpoint still checks existence and containment in the working directory.
  if (/^sandbox:/i.test(value)) return /^sandbox:\/(?!\/)/i.test(value) ? value.slice(8) : "";
  if (/^data:/i.test(value)) {
    return value.length <= 7_000_000 && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value) ? value : "";
  }
  if (/^https?:\/\//i.test(value) || value.startsWith("//")) {
    try {
      const url = new URL(value, "https://example.invalid");
      return !url.username && !url.password ? value : "";
    } catch { return ""; }
  }
  if (/^file:/i.test(value)) {
    try {
      const url = new URL(value);
      return !url.host || url.host === "localhost" ? value : "";
    } catch { return ""; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return "";
  return value;
}

export function isLocalImageLink(value: string): boolean {
  const safe = imageSource(value);
  if (!safe || /^(?:https?:\/\/|\/\/|data:)/i.test(safe)) return false;
  try { return /\.(?:png|jpe?g|gif|webp)$/i.test(decodeURIComponent(/^file:/i.test(safe) ? new URL(safe).pathname : safe)); }
  catch { return false; }
}

export function markdownUrlTransform(value: string, key: string): string {
  if (key === "src" || key === "href" && isLocalImageLink(value)) return imageSource(value);
  const safe = defaultUrlTransform(value);
  return key === "href" && !safe ? taskFileLink(value)?.href ?? "" : safe;
}

export function imagePathSource(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function localImagePath(safe: string): string | undefined {
  try { return decodeURIComponent(/^file:/i.test(safe) ? new URL(safe).pathname : safe); }
  catch { return undefined; }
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
