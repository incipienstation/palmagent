import { createHash } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { FILE_MEDIA_TYPE, type InputAttachment } from "@palmagent/shared";
import { ExecutionIdSchema } from "@palmagent/shared/executions";
import { fileBytes, fileInput, inputSource, readInputSource, type InputSource } from "../../../../platform/filesystem/input-content.js";
import { writePrivateFileAtomic } from "../../../../platform/filesystem/private-files.js";

// Only the private journal decoder interprets this tag. A colon cannot occur
// in canonical Base64. No serialized field supplies a filesystem path.
const tag = /^file-v1:([0-9a-f]{64}):([0-9]+)$/;
const location = (root: string, id: string) => join(root, ExecutionIdSchema.parse(id) + ".files");

function syncDirectory(path: string) {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function checkDirectory(dir: string) {
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || (stat.mode & 0o077) || (process.getuid && stat.uid !== process.getuid())) throw new Error("Unsafe execution file directory");
}

type FileContent = InputSource | { bytes: Buffer; digest: string; size: number };

function inlineContent(image: InputAttachment): FileContent {
  const bytes = fileBytes(image);
  return { bytes, digest: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
}

function pin(dir: string, content: FileContent) {
  const target = join(dir, content.digest);
  try {
    if ("bytes" in content) return writePrivateFileAtomic(target, content.bytes, { exclusive: true });
    const stat = lstatSync(content.path);
    if (!stat.isFile() || stat.size !== content.size) throw new Error("Invalid execution file source");
    try { linkSync(content.path, target); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
      writePrivateFileAtomic(target, readInputSource(content), { exclusive: true });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    // A later command can reuse a file already held by this execution.
    readInputSource({ path: target, digest: content.digest, size: content.size });
  }
}

// Collect immutable references before validation clones the input objects.
// Never copy the content into a SQLite parameter, even on a duplicate send.
export function prepareFiles(images?: InputAttachment[]) {
  const pins = new Map<string, FileContent>();
  const stored = images?.map(image => {
    if (!image.file) return image;
    if (image.mediaType !== FILE_MEDIA_TYPE || image.video || image.width !== undefined || image.height !== undefined) {
      throw new Error("Invalid execution file");
    }
    const content = inputSource(image) ?? inlineContent(image);
    const { digest, size } = content;
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("Invalid input digest");
    pins.set(digest, content);
    return { mediaType: FILE_MEDIA_TYPE, data: `file-v1:${digest}:${size}`, file: image.file };
  });
  function publish(root: string, id: string) {
    if (!pins.size) return;
    const dir = location(root, id);
    try { mkdirSync(dir, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    checkDirectory(dir);
    for (const content of pins.values()) pin(dir, content);
    syncDirectory(dir);
    syncDirectory(root);
  }
  return { stored, publish };
}

export function restoreFiles(root: string, id: string, images?: InputAttachment[]) {
  images?.forEach((image, index) => {
    if (!image.file) return;
    const match = tag.exec(image.data);
    if (!match) return; // Legacy inline input.
    const dir = location(root, id);
    images[index] = fileInput(image.file, { path: join(dir, match[1]), digest: match[1], size: Number(match[2]) });
  });
}

// Cleanup is secondary to the committed receipt. The next API owner retries
// after a crash or a finish by a retained older release.
export function releaseFiles(root: string, id: string) {
  try {
    const dir = location(root, id);
    checkDirectory(dir);
    for (const name of readdirSync(dir)) {
      if (/^[0-9a-f]{64}(?:\.[0-9a-f-]{36}\.tmp)?$/.test(name)) unlinkSync(join(dir, name));
    }
    rmdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error(JSON.stringify({ event: "execution_file_cleanup_failed" }));
  }
}

export function sweepFiles(root: string, state: (id: string) => string | undefined) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.endsWith(".files")) continue;
    const id = entry.name.slice(0, -6);
    if (!ExecutionIdSchema.safeParse(id).success) continue;
    const status = state(id);
    if (status === "finished" || status === "lost") releaseFiles(root, id);
    else if (!status) {
      const stat = lstatSync(join(root, entry.name), { throwIfNoEntry: false });
      if (stat && stat.mtimeMs < Date.now() - 86_400_000) releaseFiles(root, id);
    }
  }
}
