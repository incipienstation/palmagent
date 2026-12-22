import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { FILE_MEDIA_TYPE, INPUT_FILE_POLICY, type InputAttachment } from "@palmagent/shared";

// Only storage adapters can associate a validated file with a private path.
// Neither an HTTP field nor copying a wire object conveys that authority.
export type InputSource = { path: string; digest: string; size: number };
const sources = new WeakMap<InputAttachment, InputSource>();
export const inputSource = (image: InputAttachment) => sources.get(image);
export function rememberInput(image: InputAttachment, source: InputSource) {
  sources.set(image, source);
}

export function readInputSource(source: InputSource) {
  if (!lstatSync(dirname(source.path)).isDirectory()) throw new Error("Invalid input directory");
  const fd = openSync(source.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size !== source.size || stat.size > INPUT_FILE_POLICY.maxBytes) throw new Error("Invalid file input");
    const bytes = readFileSync(fd);
    if (createHash("sha256").update(bytes).digest("hex") !== source.digest) throw new Error("File input checksum mismatch");
    return bytes;
  } finally { closeSync(fd); }
}

// Editing and v1 transports still expect a Base64 string. Native execution
// accesses the source directly and never evaluates this getter.
export function fileInput(file: NonNullable<InputAttachment["file"]>, source: InputSource): InputAttachment {
  const image = Object.freeze({ mediaType: FILE_MEDIA_TYPE, get data() { return readInputSource(source).toString("base64"); }, file });
  rememberInput(image, source);
  return image;
}

export function fileBytes(image: InputAttachment) {
  if (image.mediaType !== FILE_MEDIA_TYPE) throw new Error("Invalid file attachment");
  const source = inputSource(image);
  if (source) return readInputSource(source);
  const data = image.data;
  if (data.length > Math.ceil(INPUT_FILE_POLICY.maxBytes / 3) * 4) throw new Error("Invalid file attachment");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > INPUT_FILE_POLICY.maxBytes || bytes.toString("base64") !== data) throw new Error("Invalid file attachment");
  return bytes;
}
