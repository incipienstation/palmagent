import { FILE_MEDIA_TYPE, FileMetadataSchema, INPUT_FILE_POLICY, INPUT_IMAGE_POLICY, isVideoMediaType } from "@palmagent/shared";
import type { InputAttachment } from "@palmagent/shared";
import { rasterImage } from "./output-images.js";
import { ApplicationError } from "../../../../kernel/errors.js";

import { base64ByteLength } from "../../../../kernel/binary.js";
import { videoAttachment } from "./video-input.js";

const MAX_BYTES = INPUT_IMAGE_POLICY.maxBytes;

// Only the multipart adapter supplies these freshly read bytes. Keep the normal
// JSON shape for retries and update admission. A copy or replay loses the
// association and goes through the full encoded-input validation below.
const uploads = new WeakMap<InputAttachment, Uint8Array>();

export function uploadedFile<T extends Uint8Array>(
  file: NonNullable<InputAttachment["file"]>, bytes: T, toBase64: (bytes: T) => string,
): InputAttachment {
  if (bytes.length > INPUT_FILE_POLICY.maxBytes) throw new ApplicationError("payload_too_large", "File exceeds attachment limit");
  const metadata = FileMetadataSchema.parse(file);
  const image = Object.freeze({ mediaType: FILE_MEDIA_TYPE, data: toBase64(bytes), file: Object.freeze(metadata) });
  uploads.set(image, bytes);
  return image;
}

export function isUploadedFile(image: InputAttachment) {
  return uploads.has(image);
}

// Do not retain a second copy for the lifetime of a running task.
export function takeUploadedBytes(image: InputAttachment) {
  const bytes = uploads.get(image);
  if (bytes) uploads.delete(image);
  return bytes;
}

function wireSize(raw: InputAttachment[]): number {
  // Canonical Base64 is ASCII without JSON escapes. Measure only the metadata
  // and other inputs as UTF-8, including escaped and non-ASCII filenames.
  let encoded = 0;
  const metadata = raw.map(image => {
    if (!uploads.has(image)) return image;
    encoded += image.data.length;
    return { ...image, data: "" };
  });
  return encoded + new TextEncoder().encode(JSON.stringify(metadata)).byteLength;
}

/** Shared bounded input contract for every task and message entry point. */
export function sanitizeImages(raw: unknown): InputAttachment[] | undefined {
  if (raw == null) return undefined;
  if (!Array.isArray(raw)) throw new ApplicationError("bad_request", "images must be an array");
  if (!raw.length) return undefined;
  if (raw.length > INPUT_IMAGE_POLICY.maxCount) throw new ApplicationError("bad_request", `Too many attachments (max ${INPUT_IMAGE_POLICY.maxCount})`);
  if (wireSize(raw) > INPUT_IMAGE_POLICY.maxWireBytes - 100_000) throw new ApplicationError("bad_request", "Attachments exceed the upload limit");
  return raw.map((value, index) => {
    if (uploads.has(value)) return value;
    const mediaType = String(value?.mediaType ?? "");
    const data = String(value?.data ?? "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
    if (value?.file !== undefined || mediaType === FILE_MEDIA_TYPE) {
      const file = FileMetadataSchema.safeParse(value?.file);
      const size = data.length <= Math.ceil(INPUT_FILE_POLICY.maxBytes / 3) * 4 ? base64ByteLength(data) : undefined;
      if (!file.success || mediaType !== FILE_MEDIA_TYPE || value.video || value.width !== undefined || value.height !== undefined
        || size === undefined || size > INPUT_FILE_POLICY.maxBytes) {
        throw new ApplicationError("bad_request", `Invalid file name, content, type, or size at index ${index}`);
      }
      return { mediaType, data, file: file.data };
    }
    if (isVideoMediaType(mediaType)) {
      const video = videoAttachment({ ...value, data });
      if (!video) throw new ApplicationError("bad_request", `Invalid video content, frames, type, or size at index ${index}`);
      return video;
    }
    const image = data.length * 0.75 <= MAX_BYTES ? rasterImage(mediaType, data) : undefined;
    if (!image) throw new ApplicationError("bad_request", `Invalid image content, type, or size at index ${index}`);
    return image;
  });
}
