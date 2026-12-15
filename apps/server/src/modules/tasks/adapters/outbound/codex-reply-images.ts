import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { resolve } from "node:path";
import { ApplicationError } from "../../../../kernel/errors.js";
import { MAX_IMAGE_BYTES, rasterMediaType } from "../../../../kernel/raster-image.js";
import type { PreviewSession } from "../../application/ports/outbound/attachments.js";
import { locateSession } from "./native-session.js";
import { replyImagePaths } from "./reply-image-paths.js";

const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const unavailable = () => new ApplicationError("not_found", "Image unavailable in this task's directories");
const maxTranscript = 128 * 1024 * 1024;
const maxRecord = 12 * 1024 * 1024;
type Evidence = { paths: Set<string>; digests: Set<string> };
const scans = new Map<string, Promise<Evidence>>();
let activeReads = 0;

// Keep one bounded JSONL record at a time. A partial final record may still
// be in flight when the reply arrives. It can be retried on the first read.
async function* records(file: FileHandle, size: number) {
  let parts: Buffer[] = [], length = 0;
  const stream = file.createReadStream({ autoClose: false, end: size - 1 });
  for await (const chunk of stream) {
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const end = newline < 0 ? chunk.length : newline;
      length += end - offset;
      if (length > maxRecord) throw unavailable();
      parts.push(chunk.subarray(offset, end));
      if (newline >= 0) {
        if (length) yield JSON.parse(Buffer.concat(parts, length).toString("utf8"));
        parts = [];
        length = 0;
      }
      offset = end + 1;
    }
  }
}

async function evidence(cwd: string, session: PreviewSession, messageId: string): Promise<Evidence> {
  const path = locateSession("codex", session.sessionId, cwd, session.home);
  const file = await open(path, flags);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > maxTranscript ||
        await realpath(`/proc/self/fd/${file.fd}`) !== path) throw unavailable();
    let identified = false, turn: string | undefined;
    const digests = new Set<string>();
    for await (const { type, payload } of records(file, stat.size)) {
      if (!identified) {
        if (type !== "session_meta" || payload.id !== session.sessionId ||
            await realpath(payload.cwd) !== await realpath(cwd)) throw unavailable();
        identified = true;
      } else if (type === "session_meta") throw unavailable();
      if (type === "event_msg") {
        if (payload.type === "task_started") {
          turn = typeof payload.turn_id === "string" ? payload.turn_id : undefined;
          digests.clear();
        } else if (payload.type === "task_complete" || payload.type === "turn_aborted") turn = undefined;
        else if (turn && payload.turn_id === turn && payload.type === "item_completed" &&
                 payload.item?.type === "AgentMessage" && payload.item.id === messageId) {
          const text = payload.item.content.map((part: { text?: string }) => part.text ?? "").join("\n");
          return { paths: replyImagePaths(text), digests };
        }
      }
      if (turn && type === "response_item" && ["custom_tool_call_output", "function_call_output"].includes(payload.type)
          && Array.isArray(payload.output)) {
        for (const part of payload.output) {
          if (part?.type !== "input_image" || typeof part.image_url !== "string") continue;
          const prefix = /^data:image\/(?:png|jpeg|gif|webp);base64,/i.exec(part.image_url);
          if (prefix && digests.size < 512) {
            digests.add(createHash("sha256").update(part.image_url.slice(prefix[0].length), "base64").digest("hex"));
          }
        }
      }
    }
    throw unavailable();
  } finally { await file.close(); }
}

// A sandbox link is only a locator. The provider must already have returned the
// exact bytes as tool output in the same turn, before this specific reply.
export async function readCodexReplyImage(cwd: string, path: string, session: PreviewSession, messageId: string, root = "/mnt/data") {
  if (process.platform !== "linux" || session.agent !== "codex" || !messageId ||
      !path.startsWith(root + "/") || resolve(path) !== path || activeReads >= 16) throw unavailable();
  // Bound file buffers even when many links share a single transcript scan.
  activeReads++;
  try {
    const key = JSON.stringify([session.home, session.sessionId, cwd, messageId]);
    let scan = scans.get(key);
    if (!scan) {
      if (scans.size >= 4) throw unavailable();
      scan = evidence(cwd, session, messageId).finally(() => scans.delete(key));
      scans.set(key, scan);
    }
    const { paths, digests } = await scan;
    if (!paths.has(path) || !digests.size || await realpath(path) !== path) throw unavailable();
    const file = await open(path, flags);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid!() || stat.size > MAX_IMAGE_BYTES ||
          await realpath(`/proc/self/fd/${file.fd}`) !== path) throw unavailable();
      const buffer = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
      const bytes = buffer.subarray(0, size);
      const mediaType = rasterMediaType(bytes);
      if (!mediaType || size !== stat.size || !digests.has(createHash("sha256").update(bytes).digest("hex"))) throw unavailable();
      return { bytes, mediaType };
    } finally { await file.close(); }
  } catch { throw unavailable(); }
  finally { activeReads--; }
}
