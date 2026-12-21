import type { InputAttachment } from "@palmagent/shared";
import { ATTACHMENT_METADATA_FIELD, attachmentPartName } from "@palmagent/shared/http";
import { attachmentBlob } from "./images";

/** Freeze mutable metadata, retaining immutable strings and native Blob handles. */
export function snapshotRequest<T extends object>(input: T): T {
  const { images, ...rest } = input as T & { images?: InputAttachment[] };
  return { ...structuredClone(rest), ...(images ? { images: images.map(image => {
    const { data, ...metadata } = image;
    return { ...structuredClone(metadata), data };
  }) } : {}) } as T;
}

export type UploadProgress = (percent: number) => void;

// Fetch has no upload progress events. Keep native FormData streaming and
// adapt the response to the same HTTP, version and retry handling as fetch.
function uploadFile(url: string, body: FormData, headers: Headers, signal: AbortSignal, progress: UploadProgress): Promise<Response> {
  signal.throwIfAborted();
  const xhr = new XMLHttpRequest();
  const abort = () => xhr.abort();
  return new Promise<Response>((resolve, reject) => {
    xhr.open("POST", url);
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total) progress(Math.min(99, Math.floor(event.loaded * 100 / event.total)));
    };
    xhr.upload.onload = () => progress(100);
    xhr.onerror = () => reject(new TypeError("Upload failed"));
    xhr.onabort = () => reject(signal.reason ?? new DOMException("Upload stopped", "AbortError"));
    xhr.onload = () => {
      const headers = new Headers();
      for (const line of xhr.getAllResponseHeaders().split("\r\n")) {
        const separator = line.indexOf(":");
        if (separator > 0) headers.append(line.slice(0, separator), line.slice(separator + 1));
      }
      resolve(new Response(xhr.responseText || null, { status: xhr.status, statusText: xhr.statusText, headers }));
    };
    signal.addEventListener("abort", abort, { once: true });
    progress(0);
    xhr.send(body);
  }).finally(() => signal.removeEventListener("abort", abort));
}

// Hono still owns endpoint paths and response inference. Its JSON argument is
// small metadata; replace the body at fetch time so the browser streams files.
export function attachmentFetch(input: object, fetcher?: typeof fetch, progress?: UploadProgress): typeof fetch | undefined {
  const images = (input as { images?: InputAttachment[] }).images;
  if (!images?.some(attachmentBlob)) return undefined;
  return (url, init) => {
    const body = new FormData();
    body.set(ATTACHMENT_METADATA_FIELD, JSON.stringify({ ...input, images: images.map(image => {
      const { blob, ...metadata } = image as InputAttachment & { blob?: Blob };
      return { ...metadata, ...(blob ? { binary: true } : {}) };
    }) }));
    images.forEach((image, index) => {
      const blob = attachmentBlob(image);
      if (blob) body.set(attachmentPartName(index), blob, image.file?.name ?? "attachment");
    });
    const headers = new Headers(init?.headers);
    headers.delete("content-type");
    if (!fetcher && progress && init?.signal && typeof XMLHttpRequest !== "undefined") {
      return uploadFile(String(url), body, headers, init.signal, progress);
    }
    return (fetcher ?? fetch)(url, { ...init, body, headers, cache: "no-store" });
  };
}
