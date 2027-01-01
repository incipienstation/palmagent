import { usePinkyLanguage } from "@/pinky-language";
import { isPinkyReminderCommand, parsePinkyReminderCommand } from "./pinky-reminder-command";
import { selectedBrain } from "@/pinky-preference";
import { pinkyDevice, pinkyPushEndpoint } from "@/push";
import type { PinkyReminderCommandRequest } from "@palmagent/shared";
import { sameAttachments } from "@/images";
import { gameDelivery } from "@/games/play-events";
import { isActiveTaskStatus, messageCaption } from "@palmagent/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PinkyReplyTarget, MessageQueue, PendingMessage, SubmitMessage, TaskState, AnswerRequest } from "@palmagent/shared";
import { useActionState } from "@/action-state";
import { cacheSession } from "@/query-lifecycle";
import { acceptMessageQueue, clearQueuePreview, beginTaskAction, useTaskActivity, isSendingAction, type QueuePreview, type TaskActionKind } from "@/task-activity";
import { readUpdateSnapshot, useUpdateState } from "@/update-state";
import { MessageRetryStopped } from "@/message-retry";
import { ApiError, DEFAULT_OPTION, DEFAULT_PERMISSION, PERMISSIONS } from "@/api";
import { modelSelection, useAgentCatalog } from "@/model-catalog";
import { canArchiveTask } from "@/lib/task-order";
import { hasMessageContent, useDraft, usePersistedString } from "@/hooks/useDraft";
import { useTaskOperations } from "@/hooks/remote-operations";
import { useImageAttachments } from "./useImageAttachments";
import { useSkillDraft } from "./useSkillDraft";
import { toast } from "@/shared/ui/toaster";

// A delivery receipt is not a waiting turn, even though both share server storage.
function isWaitingMessage(message: PendingMessage) {
  return message.mode === "queue" && message.status === "queued";
}

function errMsg(error: unknown) { return error instanceof Error ? error.message : String(error); }

/** Owns message retries, edit leases, optimistic previews and draft rollback. */
export function useTaskComposer(taskId: string, task: TaskState | undefined, inlineFeedback: boolean) {
  const [sendError, setSendError] = useState<{ id: string; message: string }>();
  const visibleTask = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    visibleTask.current = taskId;
    setSendError(undefined);
    return () => { visibleTask.current = undefined; };
  }, [taskId]);
  const language = usePinkyLanguage();
  const taskOperations = useTaskOperations(taskId);
  const catalog = useAgentCatalog(task?.agent ?? "codex", taskId, !!task, task?.origin === "pinky" ? task.sessionControl?.accountId : undefined);
  // Per-task draft, persisted so a deploy refresh never drops an unsent steer/follow-up.
  const [reply, setReply] = useActionState<PinkyReplyTarget | null>(`pinky-reply:${taskId}`, null);
  const draftScope = reply ? taskId + ":reply:" + reply.key : taskId;
  const [compose, setCompose] = useDraft(`draft:compose:${draftScope}`);
  const draftSkillsId = task?.sessionControl?.pinkySwitch ? draftScope + ":" + task.sessionControl.accountId : draftScope;
  const [skills, setSkills] = useSkillDraft(`draft:skills:${draftSkillsId}`);
  const [editSkills, setEditSkills] = useSkillDraft(`draft:queue-skills:${taskId}`);
  // The compose selectors mirror the task's live model/effort (DEFAULT_OPTION =
  // the agent's own default). They re-sync whenever the task's setting changes —
  // e.g. after a steer persists a new one — instead of resetting to "default"
  // each turn. Changes are captured by queued messages or the next idle Send;
  // an active Send keeps the current run settings.
  const keepRestoredSelectors = useRef(readUpdateSnapshot(`task:${taskId}:model`) !== undefined);
  const selectorVersion = useRef<string>(undefined);
  const [savedModel, saveModel] = useUpdateState(`task:${taskId}:model`, task?.model ?? DEFAULT_OPTION);
  const [savedEffort, setEffort] = useUpdateState(`task:${taskId}:effort`, task?.effort ?? DEFAULT_OPTION);
  const { model, effort, setModel } = modelSelection(catalog, savedModel, savedEffort, saveModel, setEffort, task);
  // Permission selections, including CLI defaults, persist across turns.
  const [permission, setPermission] = useUpdateState<string>(`task:${taskId}:permission`, "");
  useEffect(() => {
    if (!task) return;
    const version = JSON.stringify([taskId, task.model, task.effort, task.permission, task.agent]);
    if (version === selectorVersion.current) return;
    selectorVersion.current = version;
    if (keepRestoredSelectors.current) { keepRestoredSelectors.current = false; return; }
    saveModel(task?.model ?? DEFAULT_OPTION);
    setEffort(task?.effort ?? DEFAULT_OPTION);
    const agent = task?.agent;
    const perm = task?.permission;
    if (agent) {
      const valid = !!perm && PERMISSIONS[agent].some((p) => p.value === perm);
      setPermission(valid ? (perm as string) : DEFAULT_PERMISSION[agent]);
    }
  }, [taskId, task?.model, task?.effort, task?.permission, task?.agent]);
  const activity = useTaskActivity(taskId);
  const busy = Boolean(activity.kind);
  const normalAtt = useImageAttachments((msg) => toast({ title: msg, variant: "destructive" }), reply ? `images:${draftScope}` : undefined);
  const editAtt = useImageAttachments((msg) => toast({ title: msg, variant: "destructive" }), `queue-edit-images:${taskId}`);
  const [preferredDeliveryMode, setDeliveryMode] = usePersistedString<"send" | "queue">(`delivery:${taskId}`, "send");
  const deliveryMode = reply || task?.origin === "pinky" && isActiveTaskStatus(task.status) ? "queue" : preferredDeliveryMode;
  const [edit, setEdit] = useActionState<{ id: string; version: number; token: string; expired?: boolean } | null>(`queue-edit:${taskId}`, null);
  const [editText, setEditText] = useDraft(`draft:queue-edit:${taskId}`);
  const [submitted, setSubmitted] = useActionState<{ fingerprint: string; id: string; request: Omit<SubmitMessage, "clientMessageId"> } | null>(`message-request:${draftScope}`, null);
  const [reminderRequest, setReminderRequest] = useActionState<PinkyReminderCommandRequest | null>(`pinky-remind:${draftScope}`, null);
  const queueOverride = activity.queue;
  const setQueueOverride = (value: MessageQueue) => acceptMessageQueue(taskId, value);
  const remoteQueue = task?.messageQueue;
  const confirmedQueue = queueOverride && queueOverride.revision > (remoteQueue?.revision ?? -1) ? queueOverride : remoteQueue;
  // A late receipt takes over from a local transport error.
  const acknowledged = !!sendError && confirmedQueue?.messages.some(m => m.id === sendError.id);
  useEffect(() => { if (acknowledged) setSendError(undefined); }, [acknowledged]);
  const queue = activity.preview?.apply(confirmedQueue ?? { revision: 0, paused: false, runId: null, messages: [] }) ?? confirmedQueue;
  const compacting = queue?.compaction?.status === "running";
  const pendingDeliveries = queue?.messages.filter(m => !!m.replyTo || !isWaitingMessage(m)) ?? [];
  const displayedQueue = queue && { ...queue, messages: queue.messages.filter(isWaitingMessage) };
  const resumeDisabled = !!queue?.messages.some(m => m.status === "unknown" || m.status === "sending");
  const dismissSendError = () => setSendError(undefined);
  const draft = edit
    ? { value: editText, onChange: setEditText, attachments: editAtt, skills: editSkills, onSkillsChange: setEditSkills }
    : {
        value: compose, attachments: normalAtt, skills, onSkillsChange: setSkills,
        onChange: sendError && !acknowledged ? (value: string) => { dismissSendError(); setCompose(value); } : setCompose,
      };
  const att = draft.attachments;
  const hasDraft = hasMessageContent(draft.value, att.images, draft.skills);
  const draftReady = hasDraft && !att.preparing;
  useEffect(() => {
    if (!edit || edit.expired) return;
    const renew = () => { void taskOperations.messageAction(edit.id, { action: "renew", token: edit.token }).then(setQueueOverride).catch(() => setEdit(current => current?.id === edit.id && current.token === edit.token ? { ...current, expired: true } : current)); };
    if (busy) return;
    renew(); const timer = setInterval(renew, 20_000);
    return () => clearInterval(timer);
  }, [taskId, edit?.id, edit?.token, edit?.expired, busy]);
  async function startEdit(message: PendingMessage) {
    const token = crypto.randomUUID();
    await act("acquireEdit", async () => {
      const q = await taskOperations.messageAction(message.id, { action: "edit", version: message.version, token });
      setQueueOverride(q); setEdit({ id: message.id, version: message.version, token });
      setEditText(messageCaption(message)); setEditSkills(message.skills ?? []); editAtt.setImages(q.messages.find(m => m.id === message.id)?.images ?? []);
    });
  }
  async function endEdit(save: boolean) {
    if (!edit || busy || (save && (edit.expired || !draftReady))) return;
    const draft = edit;
    const text = editText.trim();
    const selectedSkills = editSkills;
    const images = editAtt.images;
    await act(save ? "saveEdit" : "releaseEdit", async () => {
      // The lease remains represented by the pending action until release is
      // acknowledged. Keep the draft and restore the editor on failure.
      setEdit(null);
      try {
        if (save || !draft.expired) setQueueOverride(await taskOperations.messageAction(draft.id, save
          ? { action: "save", token: draft.token, version: draft.version, text, authoredText: true as const, images, skills: selectedSkills }
          : { action: "release", token: draft.token }));
        editAtt.clear(); if (save) { setEditText(""); setEditSkills([]); }
      } catch (error) { setEdit({ ...draft, expired: true }); throw error; }
    }, undefined, { id: draft.id, label: save ? "Saving…" : "Releasing edit…", apply: q => ({ ...q, messages: q.messages.map(m => m.id === draft.id
      ? { ...m, ...(save ? { text, authoredText: true as const, images, skills: selectedSkills } : {}), editingUntil: undefined } : m) }) });
  }

  const localOwner = task?.sessionControl?.owner === "local" || task?.sessionControl?.owner === "returning";
  const shared = task?.sessionControl?.owner === "shared";
  const reconnecting = shared && task.sessionControl?.connection !== "connected";
  const status = task?.status;
  const running = status === "running";
  const queueWaits = (status !== "idle" && status !== "failed") || queue?.paused || !!queue?.runId
    || queue?.messages.some(message => message.status !== "delivered" && message.status !== "cancelled");
  const placeholder = edit ? "Edit queued message…"
    : deliveryMode === "queue" && queueWaits ? "Queue a message for later…"
    : running && !compacting ? "Guide the current task…"
    : "Message Palmagent…";
  const editedSettings = edit ? queue?.messages.find(message => message.id === edit.id)?.settings : undefined;
  const settingsReadOnly = edit
    ? "Settings are retained from the queued message."
    : running && deliveryMode === "send" ? "Messages sent now use the running turn's settings." : undefined;
  const displayedModel = settingsReadOnly ? (editedSettings?.model ?? task?.model) || DEFAULT_OPTION : model;
  const displayedEffort = settingsReadOnly ? (editedSettings?.effort ?? task?.effort) || DEFAULT_OPTION : effort;
  const awaiting = status === "awaiting_approval";
  const needsInput = status === "awaiting_input";
  const active = status !== undefined && isActiveTaskStatus(status);
  const answering = needsInput && !!task?.pendingInput;
  // `interrupted` is a flag on idle tasks, not a status, so idle covers resume.
  const composeMode: "steer" | "followup" | null = reconnecting || compacting || !task || localOwner || status === "archived" || status === "cancelled" ? null : running
    ? "steer"
    : status === "idle" || status === "failed" || deliveryMode === "queue"
      ? "followup"
      : null;

  // A suggested answer is its own explicit reply. Leave the composer, selected
  // skills, attachments and any pending reply draft alone.
  async function choosePinkyOption(clientMessageId: string, replyToKey: number, text: string) {
    if (task?.origin !== "pinky" || !composeMode || busy || edit || running) return;
    await act("send", async () => {
      setQueueOverride(await taskOperations.submitMessage({
        clientMessageId, replyToKey, text, authoredText: true, mode: "send", expectedRunId: null,
        expectedAccountId: task.sessionControl?.accountId ?? "local-" + task.agent,
        pinkyDevice: await pinkyDevice(selectedBrain()),
      }));
    });
  }

  async function send(answerWorker?: (text: string) => Promise<unknown>) {
    if (edit) { await endEdit(true); return; }
    const text = compose.trim();
    if (!draftReady || !composeMode) return;
    if (answerWorker && reply) {
      await act("send", async () => {
        if (att.images.length || skills.length) throw new Error(language === "ko" ? "작업 질문에는 텍스트로 답해 주세요." : "Reply to this question with text only.");
        await answerWorker(text);
        setCompose(current => current.trim() === text ? "" : current);
        setReply(null);
      });
      return;
    }
    if (task?.origin === "pinky" && isPinkyReminderCommand(text)) {
      await act("send", async () => {
        if (att.images.length || skills.length) throw new Error(language === "ko" ? "리마인더를 예약하려면 첨부 파일과 스킬을 제거해 주세요." : "Remove attachments and skills to schedule this reminder.");
        let request = reminderRequest;
        if (!request || request.text !== text || request.replyToKey !== reply?.key) {
          const parsed = parsePinkyReminderCommand(text, Date.now(), language);
          if ("error" in parsed) throw new Error(parsed.error);
          request = { ...parsed, text, clientMessageId: crypto.randomUUID(), replyToKey: reply?.key,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, endpoint: await pinkyPushEndpoint() };
          setReminderRequest(request);
        }
        try {
          await taskOperations.schedulePinkyReminder(request);
        } catch (error) {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) setReminderRequest(null);
          throw error;
        }
        setReminderRequest(null);
        if (reply) setReply(null);
        setCompose(current => current.trim() === text ? "" : current);
      });
      return;
    }
    const images = att.images.length ? att.images : undefined;
    // Send an override only when it differs from the task's current setting.
    // Picking "default" (DEFAULT_OPTION) sends "" — reset to the agent's default.
    const curModel = task?.model ?? DEFAULT_OPTION;
    const curEffort = task?.effort ?? DEFAULT_OPTION;
    const curPermission = task
      ? PERMISSIONS[task.agent].some((p) => p.value === task.permission)
        ? task.permission
        : DEFAULT_PERMISSION[task.agent]
      : permission;
    const override = {
      ...(model !== curModel ? { model: model === DEFAULT_OPTION ? "" : model } : {}),
      ...(effort !== curEffort ? { effort: effort === DEFAULT_OPTION ? "" : effort } : {}),
      ...(!shared && permission !== curPermission ? { permission } : {}),
    };
    const expectedAccountId = task?.origin === "pinky" ? task.sessionControl?.accountId ?? "local-" + task.agent : undefined;
    const request = { replyToKey: reply?.key, expectedAccountId, mode: deliveryMode, text, authoredText: true as const, images, ...(skills.length ? { skills } : {}), expectedRunId: confirmedQueue?.runId ?? null,
      ...(running && deliveryMode === "send" ? {} : { settings: override }) };
    const fingerprint = JSON.stringify({ mode: deliveryMode, text, skills, model, effort, permission, expectedAccountId, replyToKey: reply?.key });
    const repeat = submitted?.fingerprint === fingerprint && sameAttachments(images, submitted.request.images);
    const id = repeat ? submitted.id : crypto.randomUUID();
    const preview: PendingMessage = { replyTo: reply ?? undefined, id, version: 0, mode: deliveryMode, text, authoredText: true, images, skills, status: deliveryMode === "queue" ? "queued" : "sending" };
    const originalDraft = compose;
    await act(deliveryMode === "queue" ? "enqueue" : "send", async () => {
      if (deliveryMode === "send") gameDelivery({ id, taskId, state: "sending" });
      const submission = repeat ? submitted.request : { ...request, ...(expectedAccountId && { pinkyDevice: await pinkyDevice(selectedBrain()) }) };
      setSubmitted({ fingerprint, id, request: submission });
      setCompose(""); setSkills([]); att.clear();
      try {
        setQueueOverride(await taskOperations.submitMessage({ ...submission, clientMessageId: id }));
        if (deliveryMode === "send") gameDelivery({ id, taskId, state: "sent" });
        setSubmitted(null);
        if (reply) setReply(null);
        else setDeliveryMode("send");
      } catch (error) {
        if (deliveryMode === "send") gameDelivery({ id, taskId, state: "failed" });
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) setSubmitted(null);
        setCompose(originalDraft); setSkills(skills); att.setImages(images ?? []);
        throw error;
      }
    }, undefined, { id, submission: true, label: deliveryMode === "queue" ? "Adding…" : "Sending…", apply: q => q.messages.some(m => m.id === id) ? q : { ...q, messages: [...q.messages, preview] } });
  }

  async function act(kind: TaskActionKind, fn: () => Promise<unknown>, after?: () => void, preview?: QueuePreview) {
    const generation = cacheSession();
    const finish = beginTaskAction(taskId, kind, preview);
    if (!finish) return;
    if (preview?.submission) setSendError(undefined);
    try {
      await fn();
      if (generation === cacheSession()) after?.();
    } catch (e) {
      if (generation !== cacheSession()) return;
      clearQueuePreview(taskId);
      if (preview?.submission && preview.id && inlineFeedback && visibleTask.current === taskId && !(e instanceof MessageRetryStopped)) {
        setSendError({ id: preview.id, message: errMsg(e) });
      } else toast({ title: errMsg(e), variant: e instanceof MessageRetryStopped ? "default" : "destructive" });
      // Once transport retries settle, refresh conflicts or lost receipts without
      // starting another submission or resurrecting an already delivered entry.
      if (preview || kind === "acquireEdit") {
        // Recovery reads must not hold a restored draft or Stop retrying hostage
        // to the same unavailable connection. Queue revisions reject stale reads.
        void taskOperations.getTask().then(actual => {
          if (generation === cacheSession() && actual.messageQueue) setQueueOverride(actual.messageQueue);
        }).catch(() => { /* The stream will reconcile when connectivity returns. */ });
      }
    } finally { finish(); }
  }

  async function queueAction(message: PendingMessage, action: "send" | "delete") {
    await act(action === "send" ? "sendQueued" : "deleteQueued", async () => {
      if (action === "send") gameDelivery({ id: message.id, taskId, state: "sending" });
      try {
        setQueueOverride(await taskOperations.messageAction(message.id, action === "send"
          ? { action, version: message.version, expectedRunId: confirmedQueue?.runId ?? null }
          : { action, version: message.version }));
        if (action === "send") gameDelivery({ id: message.id, taskId, state: "sent" });
      } catch (error) { if (action === "send") gameDelivery({ id: message.id, taskId, state: "failed" }); throw error; }
    }, undefined, { id: message.id, label: "Sending…", apply: q => ({ ...q, messages: action === "delete"
      ? q.messages.filter(m => m.id !== message.id)
      : q.messages.map(m => m.id === message.id && m.status === "queued" ? { ...m, mode: "send", status: "sending" } : m) }) });
  }

  const sending = isSendingAction(activity.kind) || pendingDeliveries.some(m => m.status === "sending");
  // Preserve one primary action through submission and delayed Stop snapshots.
  const showStop = !edit && !reply && (compacting || activity.stopping || sending || (active && !hasDraft));
  const canCancel = running || status === "queued";
  const canArchive = !!task && canArchiveTask(task, confirmedQueue);

  const cancel = () => act("cancel", () => taskOperations.cancel());
  const resume = (delivery = false) => act(delivery ? "resumeDelivery" : "resumeQueue", async () => setQueueOverride(await taskOperations.resumeQueue()));
  const answer = (request: AnswerRequest, skip: boolean) => act(skip ? "skipQuestion" : "answer", () => taskOperations.answer({
    ...request, answers: skip ? request.answers.map(a => ({ ...a, selected: [], notes: undefined })) : request.answers,
  }), inlineFeedback ? undefined : () => toast({ title: "Answer sent", variant: "success" }));
  const approve = (decision: "approve" | "deny") => act(decision === "approve" ? "approve" : "deny", () => taskOperations.approve({ decision, requestId: task?.pendingApproval?.requestId ?? null }));
  return {
    sendError: acknowledged ? undefined : sendError?.message, dismissSendError,
    draft, compose, setCompose, reply, setReply, edit, startEdit, endEdit,
    deliveryMode, setDeliveryMode, confirmedQueue, queue, pendingDeliveries, displayedQueue, resumeDisabled,
    activity, busy, localOwner, reconnecting, status, running, placeholder, awaiting, answering, composeMode, showStop,
    catalog, settingsReadOnly, displayedModel, displayedEffort, setModel, setEffort,
    permission: shared ? "managed" : permission, setPermission,
    canCancel, canArchive, send, choosePinkyOption, queueAction, cancel, resume, answer, approve,
  };
}
