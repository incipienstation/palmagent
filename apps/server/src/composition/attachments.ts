import { claimImageDelivery, pruneImageDeliveries } from "../modules/tasks/adapters/outbound/image-delivery.js";
import { LocalAttachmentFiles } from "../modules/tasks/adapters/outbound/file-attachment-storage.js";
import { AttachmentMaintenanceDriver } from "../modules/tasks/adapters/inbound/attachment-maintenance.js";
import { createAttachmentMaintenance } from "../modules/tasks/application/use-cases/attachment-maintenance.js";
import { ATTACHMENT_DEFAULTS, type AttachmentPolicy } from "../modules/tasks/domain/attachment-policy.js";
import type { AttachmentIndex, AttachmentStorage } from "../modules/tasks/application/ports/outbound/attachments.js";

export function createAttachmentStorage(index: AttachmentIndex, policy: AttachmentPolicy = ATTACHMENT_DEFAULTS,
  now: () => number = () => Date.now()): AttachmentStorage {
  const files = new LocalAttachmentFiles(index, policy);
  const retention = createAttachmentMaintenance(index, files, policy, now);
  const maintenance = new AttachmentMaintenanceDriver({ prune() { if (index.pruneFiles) index.pruneFiles(policy, now()); else retention.prune(); pruneImageDeliveries(now()); } }, () => index.isOpen);
  return {
    save: (taskId, input) => files.save(taskId, input), read: (taskId, id) => files.read(taskId, id),
    saveReplyFile: (taskId, key, bytes) => files.saveReplyFile(taskId, key, bytes),
    replyFile: (taskId, key) => files.replyFile(taskId, key),
    savePreview: (taskId, key, bytes) => files.savePreview(taskId, key, bytes),
    acceptDelivery: (taskId, session, receipt) => claimImageDelivery(session, receipt, (delivery, link) => {
      files.save(taskId, [delivery.image], [delivery.path, link]);
    }),
    deliveredImageId: (taskId, path) => index.deliveredImageId(taskId, path),
    load: (taskId, attachments, purpose) => files.load(taskId, attachments, purpose),
    start: () => maintenance.start(), close: () => maintenance.close(), prune: () => maintenance.prune(),
  };
}
