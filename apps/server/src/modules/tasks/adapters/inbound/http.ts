import { admitDuringUpdate, readAdmission, type UpdateAdmission } from "./update-admission.js";
import { TURN_CONTROL_HEADER, TURN_CONTROL_VERSION } from "@palmagent/shared/http";
import { ApplicationError } from "../../../../kernel/errors.js";
import { attachmentBody } from "./attachment-body.js";
import { ConversationStepDetailsQuerySchema, ExecutionRecordsQuerySchema, ConversationDetailsQuerySchema, ConversationContentQuerySchema } from "@palmagent/shared/requests";
import { FILE_MEDIA_TYPE, AttachmentParamsSchema, SubmitMessageSchema, MessageActionSchema, CompactTaskSchema } from "@palmagent/shared";
import { Hono } from "hono";
import { ActivityDetailsQuerySchema, AnswerSchema, ApproveSchema, StopTaskSchema, CreatePinkyThreadSchema, CreateTaskSchema, EmptyBodySchema, FollowupSchema, HistoryChangesQuerySchema, HistoryQuerySchema, IdParamsSchema, MessageParamsSchema, MoveTaskPinSchema, PinTaskSchema, PinkyReminderCommandSchema, PinkyAccountSchema, PinkyReminderSchema, PinkyCheckInsSchema, RenameTaskSchema, SteerSchema, TaskQuerySchema } from "@palmagent/shared/requests";
import { jsonBody, query, params } from "../../../../platform/http/input.js";
import type { HttpDependencies } from "./http-dependencies.js";
import { TaskFileDownloadQuerySchema, TaskImageQuerySchema, TaskPreviewQuerySchema } from "@palmagent/shared/requests";
import { SideChatSendSchema, SideChatSessionSchema } from "@palmagent/shared";

export function taskRoutes({ service, admission, legacyThreads, legacyReceipt }: Pick<HttpDependencies, "service"> & { admission?: UpdateAdmission; legacyThreads?: typeof service.listPinkyThreads; legacyReceipt?: typeof service.createdTask }) {
  const app = new Hono();
  return app
    .get("/", query(TaskQuerySchema), (c) => c.json({ tasks: [...service.listTasks(c.req.valid("query").status), ...(legacyThreads?.() ?? [])] }, 200))
    .post("/", attachmentBody(legacyThreads ? CreatePinkyThreadSchema : CreateTaskSchema), async (c) => {
      const input = c.req.valid("json");
      const receipt = admitDuringUpdate(c, admission, { kind: "create", input });
      if (receipt) return receipt;
      const existing = service.createdTask(input) ?? legacyReceipt?.(input);
      if (existing && !input.pinkyReminder) return c.json({ task: existing }, 201);
      const skills = await service.resolveSkills({ repoId: input.repoId, agent: input.agent, accountId: input.accountId }, input.skills);
      return c.json({ task: service.createTask({ ...input, skills }) }, 201);
    })
    .get("/creation-receipts/:id", params(IdParamsSchema), c => {
      const { id } = c.req.valid("param");
      return readAdmission(c, admission, "create", id) ?? c.json({ task: service.getTask("t_" + id) }, 200);
    })
    .get("/:id/messages/:messageId/receipt", params(MessageParamsSchema), c => {
      const { id, messageId } = c.req.valid("param");
      const pending = readAdmission(c, admission, "message:" + id, messageId);
      if (pending) return pending;
      const queue = service.getTask(id).messageQueue;
      if (!queue) throw new ApplicationError("gone", "The original message queue is no longer available.");
      return c.json(queue, 200);
    })
    .get("/:id", params(IdParamsSchema), (c) => c.json({ task: service.getTask(c.req.valid("param").id) }, 200))
    .get("/:id/side-chat", params(IdParamsSchema), c => {
      c.header("Cache-Control", "no-store");
      return c.json({ sideChat: service.getSideChat(c.req.valid("param").id) }, 200);
    })
    .post("/:id/side-chat", params(IdParamsSchema), jsonBody(EmptyBodySchema), async c =>
      c.json({ sideChat: await service.openSideChat(c.req.valid("param").id) }, 200))
    .post("/:id/side-chat/messages", params(IdParamsSchema), jsonBody(SideChatSendSchema), async c =>
      c.json({ sideChat: await service.sendSideChat(c.req.valid("param").id, c.req.valid("json")) }, 200))
    .post("/:id/side-chat/stop", params(IdParamsSchema), jsonBody(SideChatSessionSchema), async c =>
      c.json({ sideChat: await service.stopSideChat(c.req.valid("param").id, c.req.valid("json").sessionId) }, 200))
    .delete("/:id/side-chat", params(IdParamsSchema), jsonBody(SideChatSessionSchema), c =>
      c.json({ sideChat: service.endSideChat(c.req.valid("param").id, c.req.valid("json").sessionId) }, 200))
    .get("/:id/attachments/:attachmentId", params(AttachmentParamsSchema), (c) => {
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Cross-Origin-Resource-Policy", "same-origin");
      c.header("Content-Security-Policy", "default-src 'none'; sandbox");
      const { id, attachmentId } = c.req.valid("param");
      const attachment = service.readAttachment(id, attachmentId), size = attachment.bytes.length;
      c.header("Content-Type", attachment.mediaType);
      if (attachment.mediaType === FILE_MEDIA_TYPE) c.header("Content-Disposition", "attachment");
      c.header("Accept-Ranges", "bytes");
      const range = c.req.header("If-Range") ? undefined : c.req.header("Range");
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2]));
        const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
        if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
          || start >= size || start > end || (!match[1] && Number(match[2]) === 0)) {
          c.header("Content-Range", `bytes */${size}`);
          return c.body(null, 416);
        }
        c.header("Content-Range", `bytes ${start}-${end}/${size}`);
        c.header("Content-Length", String(end - start + 1));
        return c.body(new Uint8Array(attachment.bytes.subarray(start, end + 1)), 206);
      }
      c.header("Content-Length", String(size));
      return c.body(new Uint8Array(attachment.bytes), 200);
    })
    .get("/:id/file-info", params(IdParamsSchema), query(TaskPreviewQuerySchema), async c => {
      c.header("Cache-Control", "no-store");
      return c.json(await service.inspectTaskFile(c.req.valid("param").id, c.req.valid("query").path), 200);
    })
    .get("/:id/file-download", params(IdParamsSchema), query(TaskFileDownloadQuerySchema), async c => {
      const { path, revision } = c.req.valid("query");
      const file = await service.downloadTaskFile(c.req.valid("param").id, path, revision);
      const filename = encodeURIComponent(file.name).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16));
      return c.body(file.body, 200, {
        "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        "Content-Type": FILE_MEDIA_TYPE, "Content-Length": String(file.size), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
    })
    .get("/:id/file", params(IdParamsSchema), query(TaskPreviewQuerySchema), async c => {
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Cross-Origin-Resource-Policy", "same-origin");
      c.header("Content-Security-Policy", "default-src 'none'; sandbox");
      const text = await service.readTaskFile(c.req.valid("param").id, c.req.valid("query").path);
      return c.json({ text }, 200);
    })
    .get("/:id/visualization", params(IdParamsSchema), query(TaskPreviewQuerySchema), async (c) => {
      // The document must keep its opaque origin even when opened outside our iframe.
      c.header("Content-Security-Policy", "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
      c.header("X-Frame-Options", "SAMEORIGIN");
      c.header("Cross-Origin-Resource-Policy", "same-origin");
      const bytes = await service.readTaskVisualization(c.req.valid("param").id, c.req.valid("query").path);
      return c.body(new Uint8Array(bytes), 200, { "Content-Type": "text/html; charset=utf-8" });
    })
    .get("/:id/image", params(IdParamsSchema), query(TaskImageQuerySchema), async (c) => {
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Cross-Origin-Resource-Policy", "same-origin");
      c.header("Content-Security-Policy", "default-src 'none'; sandbox");
      const { path, message } = c.req.valid("query");
      const image = await service.readTaskImage(c.req.valid("param").id, path, message);
      return c.body(new Uint8Array(image.bytes), 200, { "Content-Type": image.mediaType });
    })
    .get("/:id/account-limits", params(IdParamsSchema), async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(await service.accountLimits(c.req.valid("param").id), 200);
    })
    .patch("/:id/pin-position", params(IdParamsSchema), jsonBody(MoveTaskPinSchema), (c) => {
      const { targetId, placement } = c.req.valid("json");
      return c.json({ tasks: service.movePin(c.req.valid("param").id, targetId, placement) }, 200);
    })
    .put("/:id/pinky-reminder-command", params(IdParamsSchema), jsonBody(PinkyReminderCommandSchema), c =>
      c.json({ task: service.schedulePinkyReminder(c.req.valid("param").id, c.req.valid("json")) }, 200))
    .put("/:id/pinky-account", params(IdParamsSchema), jsonBody(PinkyAccountSchema), c =>
      c.json({ task: service.switchPinkyAccount(c.req.valid("param").id, c.req.valid("json")) }, 200))
    .put("/:id/pinky-check-ins", params(IdParamsSchema), jsonBody(PinkyCheckInsSchema), c =>
      c.json({ task: service.setPinkyCheckIns(c.req.valid("param").id, c.req.valid("json").enabled) }, 200))
    .put("/:id/pinky-reminder", params(IdParamsSchema), jsonBody(PinkyReminderSchema), (c) => {
      const { at, endpoint, replyToKey } = c.req.valid("json");
      return c.json({ task: service.setPinkyReminder(c.req.valid("param").id, at, endpoint, replyToKey) }, 200);
    })
    .patch("/:id/pin", params(IdParamsSchema), jsonBody(PinTaskSchema), (c) =>
      c.json({ task: service.pin(c.req.valid("param").id, c.req.valid("json").pinned) }, 200))
    .patch("/:id", params(IdParamsSchema), jsonBody(RenameTaskSchema), (c) => {
      const input = c.req.valid("json");
      return c.json({ task: service.rename(c.req.valid("param").id, input.title) }, 200);
    })
    .get("/:id/history/steps", params(IdParamsSchema), query(ConversationDetailsQuerySchema), async (c) => {
      const { key, after } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(await service.conversationSteps(c.req.valid("param").id, Number(key), after === undefined ? undefined : Number(after)), 200);
    })
    .get("/:id/history/step-details", params(IdParamsSchema), query(ConversationStepDetailsQuerySchema), (c) => {
      const { key, step, after } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(service.conversationStepDetails(c.req.valid("param").id, Number(key), Number(step), after === undefined ? undefined : Number(after)), 200);
    })
    .get("/:id/history/records", params(IdParamsSchema), query(ExecutionRecordsQuerySchema), (c) => {
      const { before } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(service.executionRecords(c.req.valid("param").id, before === undefined ? undefined : Number(before)), 200);
    })
    .get("/:id/history/record-content", params(IdParamsSchema), query(ConversationContentQuerySchema), (c) => {
      const { key, version, offset } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(service.executionRecordContent(c.req.valid("param").id, Number(key), version, Number(offset)), 200);
    })
    .get("/:id/history/items", params(IdParamsSchema), query(ConversationDetailsQuerySchema), (c) => {
      const { key, after } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(service.conversationDetails(c.req.valid("param").id, Number(key), after === undefined ? undefined : Number(after)), 200);
    })
    .get("/:id/history/content", params(IdParamsSchema), query(ConversationContentQuerySchema), (c) => {
      const { key, version, offset, member } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(service.conversationContent(c.req.valid("param").id, Number(key), version, Number(offset), member === undefined ? undefined : Number(member)), 200);
    })
    .get("/:id/history/details", params(IdParamsSchema), query(ActivityDetailsQuerySchema), async (c) => {
      const taskId = c.req.valid("param").id;
      const { from, through } = c.req.valid("query");
      c.header("cache-control", "no-store");
      return c.json(await service.taskActivityDetails(taskId, Number(from), Number(through)), 200);
    })
    .get("/:id/history/changes", params(IdParamsSchema), query(HistoryChangesQuerySchema), async (c) => {
      const taskId = c.req.valid("param").id;
      const { after: afterText, through: throughText, details, format, afterKey } = c.req.valid("query");
      const after = Number(afterText);
      const through = throughText === undefined ? undefined : Number(throughText);
      c.header("cache-control", "no-store");
      return c.json(format === "transcript" ? await service.conversationChanges(taskId, after, through, afterKey === undefined ? undefined : Number(afterKey))
        : service.taskHistoryChanges(taskId, after, through, details !== "summary"), 200);
    })
    .get("/:id/history", params(IdParamsSchema), query(HistoryQuerySchema), async (c) => {
      const taskId = c.req.valid("param").id;
      const { before: beforeText, details, format } = c.req.valid("query");
      c.header("cache-control", "no-store");
      const before = beforeText === undefined ? undefined : Number(beforeText);
      const includeActivityDetails = details !== "summary";
      return c.json(format === "transcript" ? await service.conversationPage(taskId, before) : service.taskHistory(taskId, before, includeActivityDetails), 200);
    })
    .delete("/:id", params(IdParamsSchema), (c) => c.json({ task: service.archive(c.req.valid("param").id) }, 200))
    .post("/:id/handoff", params(IdParamsSchema), (c) => c.json(service.handoff(c.req.valid("param").id), 200))
    .post("/:id/messages", params(IdParamsSchema), attachmentBody(SubmitMessageSchema), async (c) => {
      const id = c.req.valid("param").id, input = c.req.valid("json");
      const receipt = admitDuringUpdate(c, admission, { kind: "message", taskId: id, input });
      if (receipt) return receipt;
      const skills = await service.resolveMessageSkills(id, input);
      return c.json(service.submitMessage(id, { ...input, skills }), 202);
    })
    .post("/:id/messages/:messageId", params(MessageParamsSchema), attachmentBody(MessageActionSchema), async (c) => {
      const { id, messageId } = c.req.valid("param"), input = c.req.valid("json");
      const action = input.action === "save" ? { ...input, skills: await service.resolveSkills({ taskId: id }, input.skills) } : input;
      return c.json(service.messageAction(id, messageId, action), 200);
    })
    .post("/:id/queue/resume", params(IdParamsSchema), jsonBody(EmptyBodySchema), (c) => c.json(service.resumeQueue(c.req.valid("param").id), 200))
    .post("/:id/compact", params(IdParamsSchema), jsonBody(CompactTaskSchema), (c) =>
      c.json({ task: service.compact(c.req.valid("param").id, c.req.valid("json")) }, 202))
    .post("/:id/followup", params(IdParamsSchema), attachmentBody(FollowupSchema), (c) => {
      const input = c.req.valid("json");
      return c.json({ task: service.followup(c.req.valid("param").id, input.prompt, input.images, input.model, input.effort, input.permission) }, 202);
    })
    .post("/:id/steer", params(IdParamsSchema), attachmentBody(SteerSchema), (c) => {
      const input = c.req.valid("json");
      return c.json(service.steer(c.req.valid("param").id, input.text, input.images, input.model, input.effort, input.permission), 200);
    })
    .post("/:id/approve", params(IdParamsSchema), jsonBody(ApproveSchema), async (c) => {
      const input = c.req.valid("json");
      return c.json({ task: await service.approve(c.req.valid("param").id, input.decision, input.scope, input.requestId) }, 200);
    })
    .post("/:id/answer", params(IdParamsSchema), jsonBody(AnswerSchema), async (c) => c.json({ task: await service.answer(c.req.valid("param").id, c.req.valid("json")) }, 200))
    .post("/:id/stop", params(IdParamsSchema), jsonBody(StopTaskSchema), async c => {
      const { expectedRunId } = c.req.valid("json");
      if (c.req.header(TURN_CONTROL_HEADER) === TURN_CONTROL_VERSION && expectedRunId === undefined)
        throw new ApplicationError("bad_request", "An expected run ID is required.");
      return c.json({ task: await service.stop(c.req.valid("param").id, expectedRunId) }, 200);
    })
    .post("/:id/cancel", params(IdParamsSchema), jsonBody(EmptyBodySchema), async (c) => c.json({ task: await service.cancel(c.req.valid("param").id) }, 200));
}
