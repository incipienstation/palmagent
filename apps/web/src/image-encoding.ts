import { IMAGE_MEDIA_TYPES, type ImageAttachment } from "@palmagent/shared";

const LONG_EDGE = 1568; // Claude's documented optimal max long edge
const PASSTHROUGH_BYTES = 350_000; // below this (and within LONG_EDGE) keep the original bytes
const JPEG_QUALITY = 0.8;
const ACCEPTED = new Set<string>(IMAGE_MEDIA_TYPES);

// Encode both user images and extracted video frames without re-entering file dispatch.
export async function encodeImage(file: Blob): Promise<ImageAttachment> {
  const type = file.type;
  // GIFs lose animation on canvas; pass small ones through, downscale-to-still otherwise.
  const bitmap = await loadBitmap(file);
  const oversized = Math.max(bitmap.width, bitmap.height) > LONG_EDGE;
  if (!oversized && file.size <= PASSTHROUGH_BYTES && ACCEPTED.has(type)) {
    const width = bitmap.width, height = bitmap.height;
    bitmap.close?.();
    return { mediaType: type, data: await blobToBase64(file), width, height };
  }

  const scale = oversized ? LONG_EDGE / Math.max(bitmap.width, bitmap.height) : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d context unavailable");
  ctx.fillStyle = "#fff"; // JPEG has no alpha — flatten transparency onto white
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", JPEG_QUALITY));
  if (!blob) throw new Error("image encode failed");
  return { mediaType: "image/jpeg", data: await blobToBase64(blob), width: w, height: h };
}

interface CloseableBitmap {
  width: number;
  height: number;
  close?: () => void;
}

async function loadBitmap(file: Blob): Promise<CloseableBitmap & CanvasImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      /* fall through to <img> decode (e.g. odd types) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error ?? new Error("file read failed"));
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.readAsDataURL(blob);
  });
}
