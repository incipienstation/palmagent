import type { AgentKind, DispatchSessionRequest, InputAttachment } from "@palmagent/shared";
import type { Attachment } from "@palmagent/shared";
import type { AttachmentRecord } from "../../../domain/models.js";

import type { AttachmentPolicy } from "../../../domain/attachment-policy.js";

export interface AttachmentIndex {
  publish?(taskId: string, name: string, mediaType: string, size: number, policy: AttachmentPolicy): AttachmentRecord & { created: boolean };
  pruneFiles?(policy: AttachmentPolicy, now: number): void;
  readonly path: string;
  readonly isOpen: boolean;
  transaction<T>(work: () => T): T;
  attachment(taskId: string, id: string): AttachmentRecord | undefined;
  attachmentByDigest(taskId: string, digest: string): AttachmentRecord | undefined;
  registerDeliveredImage(taskId: string, path: string, id: string): void;
  deliveredImageId(taskId: string, path: string): string | undefined;
  insertAttachment(record: AttachmentRecord): void;
  attachmentInventory(): (AttachmentRecord & { status: string; updatedAt: number })[];
  attachmentReferences(taskId: string): { history: Set<string>; pending: Set<string> };
  deleteAttachment(id: string): void;
  setAttachmentLifecycle(id: string, unusedSince: number | null, expiredAt: number | null): void;
}

export interface AttachmentContentStorage {
  save(taskId: string, images?: readonly InputAttachment[]): Attachment[] | undefined;
  read(taskId: string, id: string): { bytes: Uint8Array; mediaType: string };
  load(taskId: string, attachments?: readonly Attachment[], purpose?: "execution"): InputAttachment[] | undefined;
}

export interface AttachmentStorage extends AttachmentContentStorage {
  saveReplyFile(taskId: string, key: string, bytes: Uint8Array): void;
  replyFile(taskId: string, key: string): StoredReplyFile | undefined;
  savePreview(taskId: string, key: string | undefined, bytes: Uint8Array): string;
  acceptDelivery(taskId: string, session: Omit<DispatchSessionRequest, "waitPid">, receipt: string): void;
  deliveredImageId(taskId: string, path: string): string | undefined;
  start(): void;
  close(): void;
  prune(): void;
}

export type AttachmentRetentionRepository = Pick<AttachmentIndex,
  "transaction" | "attachmentInventory" | "attachmentReferences" | "setAttachmentLifecycle" | "deleteAttachment">;
export interface AttachmentFileCollection {
  exists(): boolean;
  /** Called under the index writer lock, using references re-read in that transaction. */
  removeUnreferenced(retained: ReadonlySet<string>): void;
}

export interface TaskAttachmentReader {
  read(taskId: string, attachmentId: string): { bytes: Uint8Array; mediaType: string };
  load(taskId: string, attachments?: readonly Attachment[], purpose?: "execution"): InputAttachment[] | undefined;
}

export interface PreviewSession {
  agent: AgentKind;
  home: string;
  sessionId: string;
}

export interface TaskFileDownload {
  name: string;
  size: number;
  body: ReadableStream<Uint8Array>;
}

export interface StoredReplyFile {
  size: number;
  revision: string;
  read(): Uint8Array;
}

export interface TaskPreviewReader {
  /** Only for a persisted reply link or completed worker result. */
  readReplyFile(cwd: string | undefined, path: string, session?: PreviewSession, worker?: boolean): Uint8Array | undefined;
  inspectFile(worktreePath: string | undefined, path: string, stored?: StoredReplyFile): Promise<import("@palmagent/shared").TaskFileDetails>;
  downloadFile(worktreePath: string | undefined, path: string, revision: string, stored?: StoredReplyFile): Promise<TaskFileDownload>;
  readFile(worktreePath: string | undefined, requestedPath: string): Promise<string>;
  readVisualization(worktreePath: string | undefined, requestedPath: string, session?: PreviewSession): Promise<Uint8Array>;
  /** Only for an exact sandbox HTML link in the stored assistant reply. */
  readReplyVisualization(path: string): Promise<Uint8Array>;
  /** Only call for a local image link in a persisted reply or a retained worker result. */
  readReplyImage?(path: string): { bytes: Uint8Array; mediaType: string };
  readImage(worktreePath: string | undefined, requestedPath: string, session?: PreviewSession): { bytes: Uint8Array; mediaType: string };
}
