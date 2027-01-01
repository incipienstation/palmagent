import { FILE_MEDIA_TYPE, FileMetadataSchema, INPUT_FILE_POLICY, INPUT_IMAGE_POLICY, isVideoMediaType } from "@palmagent/shared";
// Client-side attachment preparation. The images wire field also carries videos and files.
// Big images are downscaled to Claude's optimal long edge and re-encoded as
// JPEG so a screenshot stays well under the proxy/body limits; small ones are
// passed through untouched.
import { encodeImage } from "./image-encoding";
import type { ImageAttachment, InputAttachment } from "@palmagent/shared";

// Native files stay outside JS strings throughout draft, retry and transport.
export type DraftAttachment = InputAttachment & { blob?: Blob };
export function attachmentBlob(image: InputAttachment): Blob | undefined {
  return (image as DraftAttachment).blob;
}
export function attachmentSize(image: InputAttachment): number {
  return attachmentBlob(image)?.size ?? Math.floor(image.data.length * 3 / 4) - (image.data.endsWith("==") ? 2 : image.data.endsWith("=") ? 1 : 0);
}
export function sameAttachments(left: readonly InputAttachment[] = [], right: readonly InputAttachment[] = []): boolean {
  return left.length === right.length && left.every((image, index) => {
    const other = right[index];
    const { data, blob, ...metadata } = image as DraftAttachment;
    const { data: otherData, blob: otherBlob, ...otherMetadata } = other as DraftAttachment;
    return data === otherData && blob === otherBlob && JSON.stringify(metadata) === JSON.stringify(otherMetadata);
  });
}

export const MAX_ATTACHMENTS = INPUT_IMAGE_POLICY.maxCount;

// Files from a paste event's clipboard (screenshots arrive as image/png files).
export function imageFilesFromClipboard(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  return Array.from(dt.items)
    .filter((it) => it.kind === "file")
    .map((it) => it.getAsFile())
    .filter((f): f is File => !!f);
}

export async function fileToAttachment(file: File | Blob): Promise<DraftAttachment> {
  const extension = file instanceof File ? file.name.split(".").pop()?.toLowerCase() : undefined;
  const inferred = !file.type || file.type === "application/octet-stream" ? ({ mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" } as Record<string, string>)[extension ?? ""] : undefined;
  if (isVideoMediaType(file.type) || inferred) return (await import("./videos")).videoToAttachment(inferred ? file.slice(0, file.size, inferred) : file);
  const type = file.type || "application/octet-stream";
  if (!type.startsWith("image/") || type === "image/svg+xml") {
    if (file.size > INPUT_FILE_POLICY.maxBytes) throw new Error(`Files must be ${INPUT_FILE_POLICY.maxBytes / 1024 / 1024} MiB or smaller.`);
    const metadata = FileMetadataSchema.safeParse({ name: file instanceof File ? file.name : "attachment" });
    if (!metadata.success) throw new Error("Use a shorter filename without slashes or control characters.");
    return { mediaType: FILE_MEDIA_TYPE, data: "", blob: file, file: metadata.data };
  }

  return encodeImage(file);
}

// The service still validates an encoded envelope. Reserve that same budget
// even though native files use fewer bytes on the multipart wire.
export function attachmentsWireSize(images: InputAttachment[]): number {
  return images.reduce((n, i) => n + (attachmentBlob(i) ? Math.ceil(attachmentBlob(i)!.size / 3) * 4 : i.data.length) + (i.video?.frames.reduce((sum, frame) => sum + frame.image.data.length, 0) ?? 0), 0);
}

export function attachmentPreviewUrl(img: ImageAttachment): string {
  return `data:${img.mediaType};base64,${img.data}`;
}
