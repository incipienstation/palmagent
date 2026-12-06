import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import type { TaskFileDetails } from "@palmagent/shared";
import { ApplicationError } from "../../../../kernel/errors.js";
import { MAX_IMAGE_BYTES, rasterMediaType } from "../../application/attachments/output-images.js";
import { sessionOutputPath } from "./session-output-directory.js";
import type { PreviewSession } from "../../application/ports/outbound/attachments.js";

const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
};

const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_VISUALIZATION_BYTES = 5 * 1024 * 1024;

export async function readTaskImage(cwd: string | undefined, path: string, nativeSession?: PreviewSession) {
  const bytes = await readPreview(cwd, path, "image", nativeSession);
  const mediaType = rasterMediaType(bytes);
  if (!mediaType) throw new ApplicationError("unsupported_media_type", "Preview supports PNG, JPEG, GIF, and WebP images");
  return { bytes, mediaType };
}

export async function readTaskFile(cwd: string | undefined, path: string) {
  const bytes = await readPreview(cwd, path, "file");
  const text = previewText(bytes);
  if (text === undefined) throw new ApplicationError("unsupported_media_type", "Only UTF-8 text files can be previewed");
  return text;
}

function previewText(bytes: Buffer) {
  if (bytes.includes(0)) return undefined;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return undefined; }
}

function fileRevision(stat: Stats) {
  return createHash("sha256").update([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":")).digest("hex");
}

export async function inspectTaskFile(cwd: string | undefined, path: string): Promise<TaskFileDetails> {
  const { handle, stat } = await openTaskFile(cwd, path, "File");
  try {
    const details = { name: basename(path), size: stat.size, revision: fileRevision(stat) };
    if (stat.size > MAX_TEXT_BYTES || /\.(?:pdf|docx?|xlsx?|pptx?|zip)$/i.test(details.name)) return details;
    return { ...details, text: previewText(await readBytes(handle, stat.size, "File")) };
  } finally { await handle.close(); }
}

export async function downloadTaskFile(cwd: string | undefined, path: string, revision: string) {
  const { handle, stat } = await openTaskFile(cwd, path, "File");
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

export function readTaskVisualization(cwd: string | undefined, path: string, nativeSession?: PreviewSession) {
  return readPreview(cwd, path, "visualization", nativeSession);
}

async function readPreview(cwd: string | undefined, path: string, kind: "image" | "visualization" | "file", nativeSession?: PreviewSession) {
  const limit = { image: MAX_IMAGE_BYTES, visualization: MAX_VISUALIZATION_BYTES, file: MAX_TEXT_BYTES }[kind];
  const label = { image: "Image", visualization: "Visualization", file: "File" }[kind];
  const { handle, stat, openedFile } = await openTaskFile(cwd, path, label, nativeSession);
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

async function openTaskFile(cwd: string | undefined, path: string, label: string, nativeSession?: PreviewSession) {
  const unavailable = () => new ApplicationError("not_found", `${label} unavailable in this task's directories`);
  if (!cwd) throw unavailable();
  try {
    const file = await realpath(resolve(cwd, path));
    let root = await realpath(cwd).catch(() => undefined);
    if (!root || !inside(root, file)) {
      if (!nativeSession) throw unavailable();
      const home = await realpath(nativeSession.home);
      root = sessionOutputPath({ ...nativeSession, home }, cwd);
      // A redirected session directory must not grant access to another session or home files.
      if (!inside(root, file) || await realpath(root) !== root) throw unavailable();
    }
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw unavailable();
      // Check the opened descriptor too on Linux, closing directory-swap races.
      const openedFile = process.platform === "linux" ? await realpath(`/proc/self/fd/${handle.fd}`) : file;
      if (!inside(root, openedFile)) throw unavailable();
      return { handle, stat, openedFile };
    } catch (error) {
      await handle.close();
      throw error;
    }
  } catch (error) {
    if (error instanceof ApplicationError) throw error;
    throw unavailable();
  }
}
