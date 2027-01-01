import { Description, DescriptionList } from "@/shared/ui/patterns/DescriptionList";
import { DetailSection } from "@/shared/ui/patterns/Detail";
import { Inline, Stack, Surface, Text } from "@/shared/ui/primitives/layout";
import { ConversationBody, ConversationScreen } from "@/design-system/screens/Workspace";
import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { usePinkyLanguage } from "@/pinky-language";
import { PinkyActivityTitle } from "./pinky/PinkyActivity";
import { useActivityControls } from "../model/useActivityControls";
import { PinkyRoomHeader, PinkyRoomMenu } from "./pinky/PinkyRoom";
import { Pending } from "@/shared/ui/spinner";
import { useContextCompaction } from "../model/useContextCompaction";
import { sideChatCommand, useSideChat } from "../model/useSideChat";
import { SideChat } from "./SideChat";
import { useNewChat } from "./useNewChat";
import { useTaskComposer } from "../model/useTaskComposer";
import { isSendingAction } from "@/task-activity";
import { useBackLayer } from "@/shared/ui/interaction/useBackLayer";
import { TerminalsView } from "@/components/Terminals";
import { stopTaskTurn } from "@/task-stop";
import { mutateTask } from "@/task-mutations";
import { ConversationDock, ConversationWelcome } from "@/design-system/product/ConversationDock";
import { MessageQueue as QueuePanel, type DeliveryControls } from "@/design-system/product/MessageQueue";
import { useUpdateState } from "@/update-state";
import { useMessageRetry } from "@/message-retry";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AGENT_NAMES,
  usesTemporaryCodexThread,
  projectConversation,
  type PinkyReplyTarget,
  isClosedTaskStatus,
  isPinkyHome,
  needsTaskAttention,
  type TaskState,
} from "@palmagent/shared";
import { notifyConversation } from "@/conversation-notifications";
import { Folder, Gamepad2, SquarePen } from "lucide-react";
import { useAppNavigation } from "@/components/AppNavigation";
import { ConfirmDialog } from "@/shared/ui/patterns/ConfirmDialog";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { IconButton } from "@/shared/ui/button";
import { Separator } from "@/shared/ui/separator";
import { useRepos } from "@/hooks/useRepos";
import { useTaskStream } from "../model/useTaskStream";
import { newTaskPath, spaceLabel } from "@/space-context";
import { navigate } from "@/router";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { DraftFailure } from "@/design-system/product/ConversationFeedback";
import { useUpdateFeedback } from "@/components/update-feedback-context";
import { AppBar, ConnPill, useOffline } from "@/components/AppShell";
import { PinkyReplyPreview } from "@/design-system/product/PinkyReplyPreview";
import { PinkyMessageReminder } from "./pinky/PinkyReminder";
import { PinkyReplyHistory } from "./pinky/PinkyReplyHistory";
import { isPinkyReminderCommand } from "../model/pinky-reminder-command";
import { pinkyConversation } from "../model/pinky-replies";
import { Composer } from "./Composer";
import { permissionLabel } from "@/components/AgentSettings";
import { AgentTag, StatusBadge } from "@/components/chips";
import { PrList } from "@/components/PrChip";
import { ExecutionRecords } from "./ExecutionRecords";
import { EventLog } from "./EventLog";
import { QuestionCard } from "@/design-system/product/Question";
import { SessionHandoff } from "./SessionHandoff";
import { Alert } from "@/shared/ui/alert";
import { sessionLabel, sessionQualifiers, taskTitle } from "@/lib/task-title";
import { TaskStatusline } from "./TaskStatusline";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/shared/ui/sheet";
import { TaskActionsMenu } from "./TaskActionsMenu";

export function TaskDetailView({ taskId: existingId, task: inboxTask, onCreated, initialRepoId, pinkyThread, projects }: { projects: TaskState[]; pinkyThread?: boolean; initialRepoId?: string; taskId?: string; task?: TaskState; onCreated?: (task: TaskState) => void }) {
  const taskId = existingId ?? "new";
  const navigation = useAppNavigation();
  const creating = !existingId;
  const messageRetry = useMessageRetry(creating ? "dispatch" : taskId);
  const newChat = useNewChat(creating, onCreated, initialRepoId);
  const [terminalOpen, setTerminalOpen] = useUpdateState(`task:${taskId}:terminal-open`, false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [indexSlot, setIndexSlot] = useState<HTMLDivElement | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const statuslineTrigger = useRef<HTMLButtonElement>(null);
  const taskActionsTrigger = useRef<HTMLButtonElement>(null);
  const roomMenuTrigger = useRef<HTMLButtonElement>(null);
  const activityTrigger = useRef<HTMLButtonElement>(null);
  const sideReturnToComposer = useRef(false);
  useBackLayer(terminalOpen, () => setTerminalOpen(false));
  const { log, transcript, conn, history, task: streamTask } = useTaskStream(taskId, !creating);
  // Trust the scoped stream's snapshot (it's the connection that's actually live
  // while you're on this page) over the inbox-provided task, which can go stale
  // when the long-lived inbox stream freezes in the background. Fall back to the
  // inbox task for the first paint before the scoped snapshot arrives.
  const task = streamTask ?? inboxTask;
  const { repos } = useRepos();
  const spaceName = task && repos.has(task.repoId) && spaceLabel(task.repoId, repos);
  useEffect(() => {
    if (task?.origin === "pinky" && location.hash.startsWith("#/task/")) {
      navigate("/pinky/" + encodeURIComponent(task.taskId), { replace: true, preserveLayers: true });
    }
  }, [task?.origin, task?.taskId]);
  const language = usePinkyLanguage();
  const inPinky = pinkyThread || task?.origin === "pinky";
  const ko = inPinky && language === "ko";
  const decisions = useActivityControls(taskId, !!inPinky && !!task && !isClosedTaskStatus(task.status), task?.status === "running", task?.lastActivityAt);
  const headerTrigger = inPinky ? activityTrigger : taskActionsTrigger;
  const side = useSideChat(taskId, !inPinky && !creating && task?.agent === "codex");
  const closeSide = () => {
    side.hide();
    requestAnimationFrame(() => {
      const target = sideReturnToComposer.current ? document.getElementById(`task-compose-${taskId}`) : taskActionsTrigger.current;
      target?.focus({ preventScroll: true });
    });
  };
  const showSide = () => { sideReturnToComposer.current = false; setTerminalOpen(false); void side.show(); };
  const attention = task && needsTaskAttention(task.status)
    ? `${taskId}:${task.status}:${JSON.stringify(task.pendingInput ?? task.pendingApproval)}` : "";
  const lastAttention = useRef("");
  useEffect(() => {
    if (attention && attention !== lastAttention.current) notifyConversation(taskId);
    lastAttention.current = attention;
  }, [attention, taskId]);
  const {
    sendError, dismissSendError, reply, setReply, catalog, activity, busy, compose, setCompose,
    draft, edit, deliveryMode, setDeliveryMode, confirmedQueue,
    queue, pendingDeliveries, displayedQueue, resumeDisabled, localOwner, reconnecting, status,
    running, placeholder, awaiting, answering, composeMode, settingsReadOnly, displayedModel,
    displayedEffort, setModel, setEffort, permission, setPermission, showStop,
    canCancel, canArchive, startEdit, endEdit, send, choosePinkyOption, queueAction, cancel, resume, answer, approve,
  } = useTaskComposer(taskId, task, !inPinky);
  const updating = useUpdateFeedback();
  const offline = useOffline();
  const historyWaiting = history.initial.status === "paused" || history.earlier.status === "paused";
  const showSessionWait = reconnecting && (inPinky || !(updating || offline || historyWaiting || messageRetry));
  const compaction = useContextCompaction(task, confirmedQueue, busy || !!edit, () => setCompose(current => current.trim() === "/compact" ? "" : current));
  const compactionLabel = compaction.running
    ? activity.stopping ? "Stopping compaction" : status === "queued" ? "Waiting to compact context" : "Compacting context"
    : activity.kind === "compact" ? activity.label : undefined;
  const cardOwnsAction = awaiting && (activity.kind === "approve" || activity.kind === "deny")
    || answering && (activity.kind === "answer" || activity.kind === "skipQuestion");
  const compactCommand = !edit && !reply && compose.trim() === "/compact";
  const sideCommand = !edit && !reply && !inPinky && task?.agent === "codex" && sideChatCommand(compose);
  const reminderCommand = !edit && inPinky && isPinkyReminderCommand(compose);
  const submit = () => {
    if (compactCommand) { compaction.request("command"); return; }
    if (sideCommand) {
      sideReturnToComposer.current = true;
      setTerminalOpen(false);
      void side.show(sideCommand[1]?.trim());
      setCompose(current => current === compose ? "" : current);
      return;
    }
    const row = reply && branches?.get(reply.key)?.rows.find(r => r.key === reply.key);
    const note = row && row.item.kind === "assistant_text" ? row.item.messageId : undefined;
    const key = note?.startsWith("pinky-note:decision:") ? note.slice("pinky-note:decision:".length) : undefined;
    const prompt = key && decisions.find(key);
    if (reply && key && !edit && prompt && prompt.kind === "question" && prompt.questions.length === 1 && !conversation?.choices.has(key)) {
      void send(text => decisions.answer(key, text));
      return;
    }
    void send();
  };
  const legacyPinky = !!existingId?.startsWith("t") && (task?.origin === "pinky" || location.hash.startsWith("#/pinky/"));
  const conversation = useMemo(() => inPinky ? pinkyConversation(transcript ?? projectConversation(log, running), legacyPinky) : undefined,
    [inPinky, transcript, log, running, legacyPinky]);
  const branches = conversation?.branches;
  const choose = !busy && !edit && !running && composeMode ? choosePinkyOption : undefined;
  const activeReply = inPinky && !edit ? reply : null;
  // A transfer represents the same submission as its optimistic queue row.
  // Receipts and other messages remain visible while the upload is in flight.
  const queuePreview = !activeReply && activity.preview && displayedQueue?.messages.find(m => m.id === activity.preview?.id);
  const visibleQueue = messageRetry && queuePreview && activity.preview?.submission && displayedQueue
    ? { ...displayedQueue, messages: displayedQueue.messages.filter(m => m !== queuePreview) } : displayedQueue;
  const [viewing, setViewing] = useState<PinkyReplyTarget | null>(null);
  const branch = viewing ? branches?.get(viewing.key) : undefined;
  const historyTrigger = useRef<HTMLElement | null>(null);
  const focusComposer = () => document.getElementById(`task-compose-${taskId}`)?.focus({ preventScroll: true });
  function selectReply(target: PinkyReplyTarget | null) {
    setReply(target);
    focusComposer();
  }
  function openReplies(target: PinkyReplyTarget, trigger: HTMLElement) {
    historyTrigger.current = trigger;
    setViewing(target);
  }
  useBackLayer(!!activeReply && !busy, () => setReply(null));
  const heading = inPinky ? "Pinky" : creating ? "New task" : task ? taskTitle(task) : "Conversation";
  const showingFirstMessage = !!newChat.preview && !history.earlier.hasMore && !log.some(item => item.kind === "status" && (item.event.payload as { subtype?: string })?.subtype === "dispatch");
  const delivery: DeliveryControls = creating ? newChat.delivery : {
    messages: [...(showingFirstMessage ? newChat.delivery.messages : []), ...pendingDeliveries],
    paused: queue?.paused ?? false, disabled: busy || localOwner || !!edit, resumeDisabled,
    onDelete: m => void queueAction(m, "delete"), onResume: () => void resume(true),
  };

  const settings = { catalog, agent: task?.agent ?? "claude", model: displayedModel, onModelChange: setModel,
    effort: displayedEffort, onEffortChange: setEffort, permission, onPermissionChange: setPermission };
  const description = deliveryMode === "queue"
    ? (ko ? "대기 중인 이 메시지에 적용됩니다." : "Applies to this queued message.")
    : (ko ? "작업이 끝난 뒤 보낼 다음 메시지에 적용됩니다." : "Applies to your next message while idle.");
  const composerNavigation = inPinky ? {} : {
    keepFocus: navigation?.desktop, onNavigateLeft: navigation?.focusSessions,
  };
  const hasComposer = creating || !localOwner && status !== "archived" && status !== "cancelled";
  // Drafts and attachments live in useTaskComposer. Keep an editable queue or edit session available.
  const questionOwnsDock = answering && !inPinky && !composeMode && !edit && !compaction.running;
  const statusline = !inPinky && task && <TaskStatusline key={taskId} task={task} triggerRef={statuslineTrigger} compactionLabel={compactionLabel} compactReason={compaction.unavailable} onCompact={() => compaction.request("statusline")} />;
  const stop = () => void stopTaskTurn(taskId, confirmedQueue?.runId);
  const startTask = () => navigate(newTaskPath(task?.repoId ?? initialRepoId));
  // Resolve duplicate names only when a confirmation opens, never on each streamed token.
  const archiveSubject = (target: TaskState) => sessionLabel(target, sessionQualifiers(projects, repos).get(target.taskId));
  const taskActions = () => task && <TaskActionsMenu task={task} archiveSubject={archiveSubject} onNewTask={!navigation?.desktop && !creating ? startTask : undefined} busy={busy} canCancel={canCancel} canArchive={canArchive} triggerRef={taskActionsTrigger} onTerminal={() => { side.hide(); setTerminalOpen(true); }}
    onSideChat={showSide} sideChatActive={side.hasSession} sideChatUnread={side.unread}
    onDetails={() => { setDetailsOpen(true); }} onRecords={() => { setRecordsOpen(true); }}
    onCompact={() => { compaction.request(); }} compactReason={compaction.unavailable}
    onCancel={() => void cancel()}
    onArchive={() => { void mutateTask(taskId, { hidden: true }); navigate(task.origin === "pinky" ? "/pinky" : "/"); }} />;

  return (
    <ConversationScreen lang={inPinky ? language : undefined} room={!!inPinky}
      panel={side.open ? "chat" : terminalOpen ? "terminal" : undefined}
      companion={<>
        {terminalOpen && <TerminalsView taskId={taskId} onClose={() => setTerminalOpen(false)} />}
        {!inPinky && task?.agent === "codex" && <SideChat side={side} task={task} onClose={closeSide} draftDisabled={!!edit} onAddToDraft={text => {
          setCompose(current => current ? `${current}\n\n${text}` : text);
          side.hide();
          requestAnimationFrame(() => document.getElementById(`task-compose-${taskId}`)?.focus({ preventScroll: true }));
        }} />}
      </>}>
      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
        {inPinky ? <PinkyRoomHeader title={heading} nested={!isPinkyHome(taskId) || (!!task && isClosedTaskStatus(task.status))}
          activity={task && <PinkyActivityTitle title={heading} controls={decisions} trigger={activityTrigger}
            closed={isClosedTaskStatus(task.status)} onDetails={() => setDetailsOpen(true)} onRecords={() => setRecordsOpen(true)} />} conn={creating ? undefined : conn}>
          <div ref={setIndexSlot} className="empty:hidden" />
          <PinkyRoomMenu controls={decisions} key={taskId} task={task} trigger={roomMenuTrigger}
            onReply={!activeReply && !busy && !edit && hasComposer ? selectReply : undefined}
            settings={settings} description={description}
            settingsDisabled={!!(settingsReadOnly || !composeMode || busy)}
            busy={busy} />
        </PinkyRoomHeader> : <AppBar title={heading} conn={historyWaiting || messageRetry || showSessionWait ? undefined : conn} conversation showDesktopTitle={!creating}
          subtitle={!navigation?.desktop && task && <>
            {spaceName && <><Folder className="size-3 shrink-0" /><span className="truncate">{spaceName}</span><span>·</span></>}
            <span className="shrink-0">{AGENT_NAMES[task.agent]}</span>
          </>}>
          {navigation?.openGame && !navigation.desktop && <IconButton aria-label="Open arcade" title="Arcade" onClick={event => navigation.openGame?.(event.currentTarget)}><Gamepad2 /></IconButton>}
          <div ref={setIndexSlot} className="empty:hidden" />
          {!navigation?.desktopSidebar && !creating && <IconButton className="pointer-events-auto touch-pan-y max-[22rem]:hidden" aria-label="New task" title="New task"
            onClick={startTask}>
            <SquarePen />
          </IconButton>}
          {taskActions()}
        </AppBar>}
        <SheetContent returnFocus={headerTrigger}>
          <SheetHeader><SheetTitle>Session details</SheetTitle></SheetHeader>
          <SheetBody className="flex flex-col gap-4 wrap-anywhere">
            <Stack gap="related">
              <SheetDescription><Text variant="list" weight="medium" tone="default">{heading}</Text></SheetDescription>
              {task && <Inline wrap gap="row">
                <StatusBadge status={task.status} interrupted={task.interrupted} sessionControl={task.sessionControl} />
                <AgentTag agent={task.agent} /><ConnPill conn={conn} />
              </Inline>}
            </Stack>
            {task && <Surface padding="row">
              <DescriptionList>
                {task.sessionControl?.accountName && <Description label="Account">{task.sessionControl.accountName}</Description>}
                {task.model && <Description label="Model">{task.model}</Description>}
                {task.effort && <Description label="Effort">{task.effort}</Description>}
                <Description label="Permission">{permissionLabel(task.agent, task.permission)}</Description>
                {task.branch && <Description label="Branch">{task.branch}</Description>}
                {!inPinky && task.worktreePath && <Description label="Directory"><code className="text-xs select-text">{task.worktreePath}</code></Description>}
                {!inPinky && task.sessionId && <Description label="Session"><code className="text-xs select-text">{task.sessionId}</code></Description>}
              </DescriptionList>
            </Surface>}
            {!!task?.prs?.length && <DetailSection label="Pull requests" title="Pull requests"><PrList prs={task.prs} /></DetailSection>}
            {task?.sessionId && !usesTemporaryCodexThread(task) && task.agent !== "antigravity" && <><Separator /><SessionHandoff task={task} /></>}
          </SheetBody>
        </SheetContent>
      </Sheet>

      {!creating && <ExecutionRecords taskId={taskId} open={recordsOpen} onOpenChange={setRecordsOpen} trigger={headerTrigger} />}

      <ConfirmDialog open={compaction.intro !== null} onOpenChange={open => { if (!open) compaction.closeIntro(); }}
        returnFocus={() => compaction.source.current === "command" ? document.getElementById(`task-compose-${taskId}`)
          : compaction.source.current === "statusline" ? statuslineTrigger.current : headerTrigger.current}
        title="Compact context?"
        description="The agent’s summary may omit details. Your chat history stays visible."
        cancel="Not now" confirm="Compact context"
        disabled={!!compaction.unavailable} onConfirm={compaction.confirm}>
        {compaction.unavailable && <p role="status" className="text-sm text-muted-foreground">{compaction.unavailable}</p>}
      </ConfirmDialog>

      <ConversationBody starting={creating && !newChat.preview} notice={localOwner
        ? <Alert className="mx-3 my-2 w-auto">
          {task?.sessionControl?.error ?? (task?.sessionControl?.owner === "returning"
            ? "Live preview of saved messages. Keep working in your local CLI, or close it to continue here."
            : "This session is controlled in a local shell. Use dispatch there to preview new messages here.")}
        </Alert>
        : showSessionWait && <div className="mx-4 my-2 text-sm text-muted-foreground">
          <Feedback state="pending">Reconnecting to your Codex session. Your draft is saved.</Feedback>
          {task?.sessionControl?.error && <p className="wrap-anywhere">{task.sessionControl.error}</p>}
        </div>}>
        <PinkyChatActions.Provider value={inPinky ? {
          decisions, thread: task, projects, archiveSubject, choose, conversation,
          openReplies: !busy && !edit ? openReplies : undefined,
          reply: task && !localOwner && !isClosedTaskStatus(task.status) && !busy && !edit ? selectReply : undefined,
        } : undefined}>
          <EventLog indexSlot={indexSlot} taskId={existingId} legacyPinky={legacyPinky}
            worktreePath={task?.worktreePath} log={log} transcript={transcript} history={history}
            live={running && !compaction.running} blocked={status === "awaiting_input" || status === "awaiting_approval"}
            activeQuestionId={answering ? task?.pendingInput?.requestId : undefined}
            approval={awaiting && !localOwner ? {
              request: task?.pendingApproval, busy: busy || reconnecting, action: activity.kind, onDecision: approve,
            } : undefined}
            empty={creating ? <ConversationWelcome title={inPinky ? (ko ? "무엇을 도와드릴까요?" : "What’s on your mind?") : "What should we work on?"} /> : undefined}
            initialTask={showingFirstMessage ? undefined : task}
            delivery={{ ...delivery, waitingForConnection: !!messageRetry, pendingHint: messageRetry ? undefined : delivery.pendingHint }} />
        </PinkyChatActions.Provider>

        {viewing && <Dialog open onOpenChange={open => { if (!open) setViewing(null); }}>
          <DialogContent showClose={false} aria-describedby={undefined} className="max-w-2xl gap-0 p-2 sm:p-3"
            returnFocus={historyTrigger}>
            <PinkyReplyHistory key={branch?.root.key ?? viewing.key} taskId={taskId} worktreePath={task?.worktreePath} legacy={legacyPinky} task={task} selected={viewing} branch={branch} choose={choose} decisions={decisions} conversation={conversation}
              pending={pendingDeliveries.filter(message => message.replyTo && (branch ? branches?.get(message.replyTo.key) === branch : message.replyTo.key === viewing.key) && !branch?.delivered.has(message.id))}
              delivery={delivery} history={history} onClose={() => setViewing(null)} />
          </DialogContent>
        </Dialog>}

        {/* Keep question navigation and the composer above the keyboard. */}
        <ConversationDock floating={hasComposer && !creating && !answering && !awaiting}
          role={activeReply ? "region" : undefined} aria-label={activeReply ? (ko ? "메시지에 답장" : "Replying to message") : undefined}
          onKeyDown={activeReply ? event => {
            if (event.key === "Escape" && !busy && !event.defaultPrevented && !event.nativeEvent.isComposing && event.currentTarget.contains(event.target as Node)) {
              event.preventDefault();
              selectReply(null);
            }
          } : undefined}
          transfer={messageRetry}
          feedback={<>
            {activity.label && !messageRetry && !queuePreview && !isSendingAction(activity.kind) && !compactionLabel && !cardOwnsAction &&
              <p role="status" className="w-fit rounded-full bg-background px-2 py-1 text-xs text-muted-foreground"><Pending>{activity.label}</Pending></p>}
            {sendError && !inPinky && !creating && !edit && <DraftFailure message={sendError} dismiss={dismissSendError} />}
            {compaction.error && !creating && <Feedback state="error" className="rounded-2xl bg-background"
              retry={compaction.unavailable ? undefined : { busy: false, onRetry: compaction.retry, label: ko ? "다시 시도" : "Retry" }}>
              {compaction.error}
            </Feedback>}
            {creating && newChat.notices}
          </>}
          interaction={answering && task?.pendingInput && (
            <QuestionCard docked
              key={`${taskId}:${task.pendingInput.requestId}`}
              checkpointKey={`${taskId}:${task.pendingInput.requestId}`}
              questions={task.pendingInput.questions}
              busy={busy} action={activity.kind} usage={questionOwnsDock && statusline}
              onStop={questionOwnsDock && !localOwner ? stop : undefined} stopping={!!activity.stopping}
              onSubmit={(answers, skip) => answer({ requestId: task.pendingInput!.requestId, answers }, !!skip)}
            />
          )}
          queue={visibleQueue && <QueuePanel queue={visibleQueue} pending={activity.preview} disabled={busy || localOwner || !!edit} resumeDisabled={resumeDisabled}
            onEdit={m => void startEdit(m)}
            onSend={m => void queueAction(m, "send")}
            onDelete={m => void queueAction(m, "delete")}
            onResume={() => void resume()} />}
          context={creating ? (!inPinky || !newChat.pinkySettings) && newChat.workspace : !hasComposer && !questionOwnsDock && statusline}
          reply={activeReply && <PinkyReplyPreview target={activeReply} busy={busy} onClose={() => selectReply(null)}>
            {task && !isClosedTaskStatus(task.status) && <PinkyMessageReminder task={task} target={activeReply} iconOnly />}
          </PinkyReplyPreview>}>
          {hasComposer && !questionOwnsDock && (creating ? <Composer {...newChat.composer} compact={!!inPinky} {...composerNavigation} /> : <Composer {...composerNavigation}
            {...draft} compact={!!inPinky} usage={statusline} target={task && { taskId, repoId: task.repoId }}
            voiceScope={`${taskId}:${edit?.id ?? reply?.key ?? "draft"}`} id={`task-compose-${taskId}`} label={ko ? "메시지" : "Message"}
            busy={busy} disabled={!composeMode && !edit && !compaction.running}
            placeholder={reply && !edit ? (ko ? "답장 쓰기…" : "Write a reply…") : inPinky && !edit ? (ko ? "Pinky에게 메시지 보내기…" : "Message Pinky…") : placeholder}
            onStop={showStop ? stop : undefined} stopping={!!activity.stopping}
            stopLabel={compaction.running ? (ko ? "컨텍스트 압축 중지" : "Stop compaction") : (ko ? "중지" : "Stop")}
            action={reply ? (ko ? "답장 보내기" : "Send reply") : (ko ? "보내기" : "Send now")} settingsReadOnly={settingsReadOnly}
            onSend={submit} sendDisabled={!edit && !!reply && !composeMode}
            editor={edit && { expired: edit.expired, onCancel: () => void endEdit(false) }}
            commandActive={compactCommand || !!sideCommand || !!reminderCommand}
            delivery={inPinky ? undefined : { mode: deliveryMode, onMode: setDeliveryMode }}
            description={description} settings={settings} />)}
        </ConversationDock>
      </ConversationBody>
      {creating && newChat.picker}
    </ConversationScreen>
  );
}
