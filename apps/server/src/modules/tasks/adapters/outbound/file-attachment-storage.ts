import { FILE_MEDIA_TYPE, INPUT_FILE_POLICY, INPUT_VIDEO_POLICY, isVideoMediaType } from "@palmagent/shared";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, statfsSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Attachment, InputAttachment } from "@palmagent/shared";
import type { AttachmentRecord } from "../../domain/models.js";
import type { AttachmentIndex, AttachmentContentStorage, AttachmentFileCollection } from "../../application/ports/outbound/attachments.js";
import { ATTACHMENT_DEFAULTS, type AttachmentPolicy } from "../../domain/attachment-policy.js";
import { ApplicationError } from "../../../../kernel/errors.js";
import { MAX_IMAGE_BYTES, rasterMediaType } from "../../application/attachments/output-images.js";
import { fileInput, rememberInput } from "../../../../platform/filesystem/input-content.js";
import { ensurePrivateDirectory, writePrivateFileAtomic } from "../../../../platform/filesystem/private-files.js";
import { sanitizeImages, takeUploadedBytes } from "../../application/attachments/image-input.js";
import { videoMediaType } from "../../application/attachments/video-input.js";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const reference = ({ id, mediaType, size }: AttachmentRecord, image: InputAttachment): Attachment => ({ id, mediaType, size,
  ...(image.file ? { file: image.file } : {}),
  ...(image.width && image.height ? { width: image.width, height: image.height } : {}) });

/** Immutable private files with a task-scoped SQLite index. Only the index grants access. */
export class LocalAttachmentFiles implements AttachmentContentStorage, AttachmentFileCollection {
  private readonly directory: string;
  constructor(private readonly db: AttachmentIndex, private readonly policy: AttachmentPolicy = ATTACHMENT_DEFAULTS) {
    this.directory = join(dirname(db.path), "attachments", basename(db.path));
  }
  save(taskId: string, images?: readonly InputAttachment[], deliveryPaths?: readonly string[]): Attachment[] | undefined {
    const normalized = sanitizeImages(images);
    if (!normalized) return undefined;
    const flat = normalized.flatMap(image => [image, ...(image.video?.frames.map(frame => frame.image) ?? [])]);
    const records = this.store(taskId, flat.map(image => ({
      bytes: takeUploadedBytes(image) ?? Buffer.from(image.data, "base64"), mediaType: image.mediaType as Attachment["mediaType"],
    })), deliveryPaths);
    let offset = 0;
    return normalized.map(image => {
      const record = records[offset++];
      const ref = reference(record, image);
      // Multipart submissions retain this frozen object on a first turn.
      if (image.file && Object.isFrozen(image)) rememberInput(image, this.source(record));
      if (!image.video) return ref;
      return { ...ref, video: { duration: image.video.duration,
        frames: image.video.frames.map(frame => ({ ...reference(records[offset++], frame.image), timestamp: frame.timestamp })) } };
    });
  }
  // Reuse the delivery index and its retention references. Reply files have
  // distinct keys from image paths, staged receipts and message images.
  saveReplyFile(taskId: string, key: string, bytes: Uint8Array) {
    if (bytes.length > INPUT_FILE_POLICY.maxBytes) throw new ApplicationError("payload_too_large", "File exceeds the attachment limit");
    this.store(taskId, [{ mediaType: FILE_MEDIA_TYPE, bytes }], [key]);
  }
  replyFile(taskId: string, key: string) {
    const id = this.db.deliveredImageId(taskId, key);
    if (!id) return;
    const record = this.db.attachment(taskId, id);
    if (record?.mediaType !== FILE_MEDIA_TYPE) throw new ApplicationError("not_found", "File unavailable");
    if (record.expiredAt !== null) throw new ApplicationError("gone", "File expired under the archived conversation retention policy");
    return { size: record.size, revision: record.digest, read: () => this.read(taskId, id).bytes };
  }
  savePreview(taskId: string, key: string | undefined, bytes: Uint8Array) {
    const mediaType = rasterMediaType(bytes);
    if (!mediaType || bytes.length > MAX_IMAGE_BYTES) throw new ApplicationError("bad_request", "Invalid preview image");
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return this.store(taskId, [{ mediaType, bytes: buffer }], [key ?? digest(buffer)])[0].id;
  }
  private store(taskId: string, files: { bytes: Uint8Array; mediaType: Attachment["mediaType"] }[], deliveryPaths?: readonly string[]) {
    ensurePrivateDirectory(this.directory);
    const created: string[] = [];
    try {
      return this.db.transaction(() => {
        // Charge actual directory bytes, including orphan files and failed deletions.
        // A single transaction serializes admission across processes using this DB.
        const records = files.map(image => {
          if (this.db.publish) {
            // Stage bytes beside the final inode while holding the owner transaction.
            // Large multipart uploads never enter the JSON command channel.
            const name = randomUUID() + "." + randomUUID() + ".tmp";
            const path = join(this.directory, name);
            const fd = openSync(path, "wx", 0o600);
            try {
              try { writeFileSync(fd, image.bytes); } finally { closeSync(fd); }
              const record = this.db.publish(taskId, name, image.mediaType, image.bytes.length, this.policy);
              if (record.created) created.push(join(this.directory, record.id));
              return record;
            } finally { this.remove(path); }
          }
          const hash = digest(image.bytes);
          const existing = this.db.attachmentByDigest(taskId, hash);
          if (existing && existing.mediaType !== image.mediaType) throw new ApplicationError("bad_request", "This content was already attached with a different media type");
          if (existing && existing.expiredAt === null) {
            try {
              this.read(taskId, existing.id);
              this.db.setAttachmentLifecycle(existing.id, null, null);
              return existing;
            } catch (error) { if (!(error instanceof ApplicationError)) throw error; }
          }
          this.assertCapacity(image.bytes.length);
          const record: AttachmentRecord = existing ?? { id: randomUUID(), taskId, mediaType: image.mediaType,
            size: image.bytes.length, digest: hash, unusedSince: null, expiredAt: null };
          const path = join(this.directory, record.id);
          if (!existing) created.push(path);
          writePrivateFileAtomic(path, image.bytes);
          if (existing) this.db.setAttachmentLifecycle(existing.id, null, null);
          else this.db.insertAttachment(record);
          return record;
        });
        for (const path of deliveryPaths ?? []) this.db.registerDeliveredImage(taskId, path, records[0].id);
        return records;
      });
    } catch (error) {
      for (const path of created) this.remove(path);
      if (error instanceof Error && /^(Attachment storage is full|Not enough disk space)/.test(error.message))
        throw new ApplicationError("insufficient_storage", error.message);
      if (error instanceof Error && /^(Invalid stored attachment|This content was already)/.test(error.message))
        throw new ApplicationError("bad_request", error.message);
      if (["ENOSPC", "EDQUOT"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        throw new ApplicationError("insufficient_storage", "Not enough disk space for attachments. Free disk space, then retry.");
      }
      throw error;
    }
  }
  read(taskId: string, id: string) {
    const record = this.db.attachment(taskId, id);
    if (!record) throw new ApplicationError("not_found", "Attachment not found");
    if (record.expiredAt !== null) throw new ApplicationError("gone", "Attachment expired under the archived conversation retention policy");
    let fd: number | undefined;
    try {
      fd = openSync(join(this.directory, record.id), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size !== record.size || stat.size > (record.mediaType === FILE_MEDIA_TYPE ? INPUT_FILE_POLICY.maxBytes : isVideoMediaType(record.mediaType) ? INPUT_VIDEO_POLICY.maxBytes : MAX_IMAGE_BYTES)) throw new Error("Invalid stored attachment");
      const bytes = readFileSync(fd);
      if (digest(bytes) !== record.digest || (record.mediaType !== FILE_MEDIA_TYPE && (isVideoMediaType(record.mediaType) ? videoMediaType(bytes) : rasterMediaType(bytes)) !== record.mediaType)) throw new Error("Invalid stored attachment");
      return { bytes, mediaType: record.mediaType };
    } catch {
      throw new ApplicationError("not_found", "Attachment unavailable");
    } finally { if (fd !== undefined) closeSync(fd); }
  }
  private source({ id, digest, size }: AttachmentRecord) {
    return { path: join(this.directory, id), digest, size };
  }
  load(taskId: string, attachments?: readonly Attachment[], purpose?: "execution"): InputAttachment[] | undefined {
    return attachments?.map(attachment => {
      if (purpose === "execution" && attachment.file) {
        const record = this.db.attachment(taskId, attachment.id);
        if (!record || record.mediaType !== FILE_MEDIA_TYPE) throw new ApplicationError("not_found", "Attachment not found");
        if (record.expiredAt !== null) throw new ApplicationError("gone", "Attachment expired under the archived conversation retention policy");
        const source = this.source(record);
        const stat = lstatSync(source.path, { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.size !== source.size) throw new ApplicationError("not_found", "Attachment unavailable");
        return fileInput(attachment.file, source);
      }
      const { bytes, mediaType } = this.read(taskId, attachment.id);
      return { mediaType, data: bytes.toString("base64"), ...(attachment.file ? { file: attachment.file } : {}), ...(attachment.video ? { video: {
        duration: attachment.video.duration, frames: attachment.video.frames.map(frame => {
          const stored = this.read(taskId, frame.id);
          return { timestamp: frame.timestamp, image: { mediaType: stored.mediaType, data: stored.bytes.toString("base64") } };
        }),
      } } : {}) };
    });
  }
  exists(): boolean { return existsSync(this.directory); }
  removeUnreferenced(retained: ReadonlySet<string>): void {
    for (const name of readdirSync(this.directory)) {
      if (/^[0-9a-f-]{36}(?:\.[0-9a-f-]{36}\.tmp)?$/.test(name) && !retained.has(name)) this.remove(join(this.directory, name));
    }
  }
  private assertCapacity(bytes: number): void {
    // Recheck each physical write, accounting for completed repairs and filesystem
    // activity since the preceding file. Atomic replacement needs a temporary copy.
    if (this.usedBytes() + bytes > this.policy.maxBytes) {
      throw new ApplicationError("insufficient_storage", "Attachment storage is full. Free space or increase ATTACHMENT_MAX_BYTES, then retry.");
    }
    if (this.freeBytes() - bytes < this.policy.minFreeBytes) {
      throw new ApplicationError("insufficient_storage", "Not enough disk space for attachments. Free disk space, then retry.");
    }
  }
  private usedBytes(): number {
    return readdirSync(this.directory).reduce((total, name) => total + lstatSync(join(this.directory, name)).size, 0);
  }
  private freeBytes(): number {
    try {
      const { bavail, bsize } = statfsSync(this.directory);
      return bavail * bsize;
    } catch { throw new ApplicationError("insufficient_storage", "Cannot check attachment disk space. Check storage access, then retry."); }
  }
  private remove(path: string): void {
    try { unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
}
