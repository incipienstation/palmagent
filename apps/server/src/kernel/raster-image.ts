import { decodeBase64, encodeBase64, ascii, startsWith, readNumber } from "./binary.js";
import type { ImageAttachment, IMAGE_MEDIA_TYPES } from "@palmagent/shared";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export function rasterMediaType(bytes: Uint8Array): (typeof IMAGE_MEDIA_TYPES)[number] | undefined {
  if (startsWith(bytes, [137,80,78,71,13,10,26,10])) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
}

function imageDimensions(bytes: Uint8Array, mediaType: ImageAttachment["mediaType"]): Pick<ImageAttachment, "width" | "height"> {
  let width: number | undefined, height: number | undefined;
  if (mediaType === "image/png" && bytes.length >= 24) {
    width = readNumber(bytes, 16, 4);
    height = readNumber(bytes, 20, 4);
  } else if (mediaType === "image/gif" && bytes.length >= 10) {
    width = readNumber(bytes, 6, 2, true);
    height = readNumber(bytes, 8, 2, true);
  } else if (mediaType === "image/webp" && bytes.length >= 25) {
    const chunk = ascii(bytes, 12, 16);
    if (chunk === "VP8X" && bytes.length >= 30) {
      width = 1 + readNumber(bytes, 24, 3, true);
      height = 1 + readNumber(bytes, 27, 3, true);
    } else if (chunk === "VP8L" && bytes[20] === 0x2f) {
      const bits = readNumber(bytes, 21, 4, true);
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
    } else if (chunk === "VP8 " && bytes.length >= 30
      && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      width = readNumber(bytes, 26, 2, true) & 0x3fff;
      height = readNumber(bytes, 28, 2, true) & 0x3fff;
    }
  } else if (mediaType === "image/jpeg" && bytes.length >= 4) {
    const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0x00) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = readNumber(bytes, offset, 2);
      if (length < 2 || offset + length > bytes.length) break;
      if (frameMarkers.has(marker) && length >= 7) {
        height = readNumber(bytes, offset + 3, 2);
        width = readNumber(bytes, offset + 5, 2);
        break;
      }
      offset += length;
    }
  }
  return width && height && width <= 100_000 && height <= 100_000 ? { width, height } : {};
}

export function rasterImage(mediaType: unknown, data: unknown): ImageAttachment | undefined {
  if (typeof mediaType !== "string" || typeof data !== "string" || data.length > MAX_IMAGE_BYTES * 4 / 3 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return;
  const bytes = decodeBase64(data);
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return;
  const valid = rasterMediaType(bytes) === mediaType;
  return valid ? { mediaType, data: encodeBase64(bytes), ...imageDimensions(bytes, mediaType as ImageAttachment["mediaType"]) } : undefined;
}

export function dataUrlImage(value: unknown): ImageAttachment | undefined {
  if (typeof value !== "string" || value.length > MAX_IMAGE_BYTES * 4 / 3 + 64) return;
  const prefix = /^data:(image\/(?:png|jpeg|gif|webp));base64,/i.exec(value);
  return prefix ? rasterImage(prefix[1].toLowerCase(), value.slice(prefix[0].length)) : undefined;
}
