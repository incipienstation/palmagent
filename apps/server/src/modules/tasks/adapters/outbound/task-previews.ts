import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, type Stats } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { INPUT_FILE_POLICY, type TaskFileDetails } from "@palmagent/shared";
import { ApplicationError } from "../../../../kernel/errors.js";
import { MAX_IMAGE_BYTES, rasterMediaType } from "../../application/attachments/output-images.js";
import { sessionOutputPath } from "./session-output-directory.js";
import type { PreviewSession, StoredReplyFile } from "../../application/ports/outbound/attachments.js";

const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
};

const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_VISUALIZATION_BYTES = 5 * 1024 * 1024;

export function readTaskImage(cwd: string | undefined, path: string, nativeSession?: PreviewSession) {
  // Acquire the bytes before the reply can be published and its workspace cleaned up.
  return readImageTarget(taskFileTarget(cwd, path, "Image", nativeSession));
}

// The caller verifies the exact link against a stored assistant reply. An exported
// image need not have been inspected by a tool, which may resize it or flatten a GIF.
export function readReplyImage(path: string, root = "/mnt/data") {
  return readImageTarget(replyTarget(path, root, "Image"));
}

function replyTarget(path: string, root: string, label: string) {
  try {
    if (process.platform !== "linux" || !isAbsolute(path) || resolve(path) !== path || !inside(root, path)
      || realpathSync(root) !== root || realpathSync(path) !== path) throw unavailable(label);
    return { file: path, root, label, exported: true };
  } catch { throw unavailable(label); }
}

type PreviewTarget = { file: string; root: string; label: string; exported?: boolean };

function readImageTarget(target: PreviewTarget) {
  const image = readTargetBytes(target, MAX_IMAGE_BYTES);
  const mediaType = rasterMediaType(image);
  if (!mediaType) throw new ApplicationError("unsupported_media_type", "Preview supports PNG, JPEG, GIF, and WebP images");
  return { bytes: image, mediaType };
}

// Capture before event publication or worker cleanup. A workspace source link
// stays live. An exported file or a worker result can have any file extension.
export function readReplyFile(cwd: string | undefined, path: string, session?: PreviewSession, worker = false, root = "/mnt/data") {
  let target: PreviewTarget;
  if (isAbsolute(path) && inside(root, path)) target = replyTarget(path, root, "File");
  else {
    if (!cwd) throw unavailable("File");
    if (!worker && inside(resolve(cwd), resolve(cwd, path))
      && !/\.(?:pdf|docx?|xlsx?|pptx?|od[stp]|rtf|csv|tsv|zip|tar|gz|tgz|bz2|xz|7z|rar)$/i.test(path)) return;
    target = taskFileTarget(cwd, path, "File", session);
    if (target.file !== resolve(cwd, path)) throw unavailable("File");
    target.exported = process.platform === "linux";
  }
  return readTargetBytes(target, INPUT_FILE_POLICY.maxBytes);
}

function readTargetBytes(target: PreviewTarget, limit: number) {
  const { label } = target;
  let fd: number;
  try { fd = openSync(target.file, flags); } catch { throw unavailable(label); }
  try {
    const stat = fstatSync(fd);
    checkOpenedFile(target, fd, stat);
    if (stat.size > limit) throw new ApplicationError("payload_too_large", `${label} exceeds the ${limit / (1024 * 1024)} MB preview limit`);
    const bytes = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length !== stat.size || fileRevision(stat) !== fileRevision(fstatSync(fd)))
      throw new ApplicationError("conflict", label + " changed while loading");
    return bytes.subarray(0, length);
  } finally { closeSync(fd); }
}

export async function readTaskFile(cwd: string | undefined, path: string) {
  const bytes = await readPreview(taskFileTarget(cwd, path, "File"), "file");
  const text = previewText(bytes);
  if (text === undefined) throw new ApplicationError("unsupported_media_type", "Only UTF-8 text files can be previewed");
  return text;
}

function previewText(bytes: Uint8Array) {
  if (bytes.includes(0)) return undefined;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return undefined; }
}

function fileRevision(stat: Stats) {
  return createHash("sha256").update([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":")).digest("hex");
}

export async function inspectTaskFile(cwd: string | undefined, path: string, stored?: StoredReplyFile): Promise<TaskFileDetails> {
  if (stored) {
    const { size, revision } = stored;
    const name = basename(path);
    const details = { name, size, revision };
    if (/\.pdf$/i.test(name)) return { ...details, pdf: true };
    if (size > MAX_TEXT_BYTES || /\.(?:docx?|xlsx?|pptx?|zip)$/i.test(name)) return details;
    return { ...details, text: previewText(stored.read()) };
  }
  const { handle, stat } = await openPreview(taskFileTarget(cwd, path, "File"));
  try {
    const details = { name: basename(path), size: stat.size, revision: fileRevision(stat) };
    if (stat.size > MAX_TEXT_BYTES || /\.(?:pdf|docx?|xlsx?|pptx?|zip)$/i.test(details.name)) return details;
    return { ...details, text: previewText(await readBytes(handle, stat.size, "File")) };
  } finally { await handle.close(); }
}

export async function downloadTaskFile(cwd: string | undefined, path: string, revision: string, stored?: StoredReplyFile) {
  if (stored) {
    if (stored.revision !== revision) throw new ApplicationError("conflict", "This file changed. Reopen the link to review it again.");
    const bytes = stored.read();
    return { name: basename(path), size: stored.size, body: new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(bytes); controller.close(); },
    }) };
  }
  const { handle, stat } = await openPreview(taskFileTarget(cwd, path, "File"));
  try {
    if (fileRevision(stat) !== revision) throw new ApplicationError("conflict", "This file changed. Reopen the link to review it again.");
    // Read only the reviewed length and release the descriptor on completion or cancellation.
    let remaining = stat.size;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (remaining > 0) {
            const chunk = Buffer.alloc(Math.min(remaining, 64 * 1024));
            const { bytesRead } = await handle.read(chunk);
            if (!bytesRead) throw new Error("File changed during download");
            remaining -= bytesRead;
            controller.enqueue(chunk.subarray(0, bytesRead));
          }
          if (!remaining) {
            await handle.close();
            controller.close();
          }
        } catch (error) {
          await handle.close();
          controller.error(error);
        }
      },
      cancel: () => handle.close(),
    });
    return { name: basename(path), size: stat.size, body };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function readTaskVisualization(cwd: string | undefined, path: string, nativeSession?: PreviewSession) {
  return readPreview(taskFileTarget(cwd, path, "Visualization", nativeSession), "visualization");
}

export async function readReplyVisualization(path: string, root = "/mnt/data") {
  return readPreview(replyTarget(path, root, "Visualization"), "visualization");
}

async function readPreview(target: PreviewTarget, kind: "visualization" | "file") {
  const limit = { visualization: MAX_VISUALIZATION_BYTES, file: MAX_TEXT_BYTES }[kind];
  const { label } = target;
  const { handle, stat, openedFile } = await openPreview(target);
  try {
    if (stat.size > limit) throw new ApplicationError("payload_too_large", `${label} exceeds the ${limit / (1024 * 1024)} MB preview limit`);
    if (kind === "visualization" && !/\.html?$/i.test(openedFile)) {
      throw new ApplicationError("unsupported_media_type", "Visualization requires an HTML file");
    }
    return await readBytes(handle, stat.size, label);
  } finally { await handle.close(); }
}

async function readBytes(handle: FileHandle, size: number, label: string) {
  const buffer = Buffer.alloc(size + 1);
  let length = 0;
  while (length < buffer.length) {
    const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
    if (!bytesRead) break;
    length += bytesRead;
  }
  if (length !== size) throw new ApplicationError("conflict", `${label} changed while loading; retry the preview`);
  return buffer.subarray(0, length);
}

const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const unavailable = (label: string) => new ApplicationError("not_found", `${label} unavailable in this task's directories`);

function taskFileTarget(cwd: string | undefined, path: string, label: string, nativeSession?: PreviewSession) {
  if (!cwd) throw unavailable(label);
  try {
    const file = realpathSync(resolve(cwd, path));
    let root: string | undefined;
    try { root = realpathSync(cwd); } catch { /* Session output can outlive the checkout. */ }
    if (!root || !inside(root, file)) {
      if (!nativeSession) throw unavailable(label);
      root = sessionOutputPath({ ...nativeSession, home: realpathSync(nativeSession.home) }, cwd);
      if (!inside(root, file) || realpathSync(root) !== root) throw unavailable(label);
    }
    return { file, root, label };
  } catch { throw unavailable(label); }
}

function checkOpenedFile(target: PreviewTarget, fd: number, stat: Stats) {
  const openedFile = process.platform === "linux" ? realpathSync(`/proc/self/fd/${fd}`) : target.file;
  if (!stat.isFile() || !inside(target.root, openedFile)) throw unavailable(target.label);
  if (target.exported && (openedFile !== target.file || stat.uid !== process.getuid!() || stat.nlink !== 1)) throw unavailable(target.label);
  return openedFile;
}

async function openPreview(target: PreviewTarget) {
  const { label } = target;
  const handle = await open(target.file, flags).catch(() => { throw unavailable(label); });
  try {
    const stat = await handle.stat();
    return { handle, stat, openedFile: checkOpenedFile(target, handle.fd, stat) };
  } catch {
    await handle.close();
    throw unavailable(label);
  }
}

export const taskPreviews = {
  inspectFile: inspectTaskFile, downloadFile: downloadTaskFile, readFile: readTaskFile,
  readReplyImage, readReplyVisualization, readReplyFile,
  readImage: readTaskImage, readVisualization: readTaskVisualization,
};
