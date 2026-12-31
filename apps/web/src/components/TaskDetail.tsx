import { Description, DescriptionList } from "@/design-system/patterns/DescriptionList";
import { DetailSection } from "@/design-system/patterns/Detail";
import { Inline, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { OpenOverlayItem } from "@/design-system/patterns/ActionMenu";
import { ConversationBody, ConversationScreen } from "@/design-system/screens/Workspace";
import { PinkyChatActions } from "./PinkyChatActions";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyActivityTitle, useActivityControls } from "./PinkyActivity";
import { PinkyRoomHeader, PinkyRoomMenu } from "./PinkyRoom";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import { Pending } from "@/components/ui/spinner";
import { useContextCompaction } from "../hooks/useContextCompaction";
import { sideChatCommand, useSideChat } from "../hooks/useSideChat";
import { SideChat } from "./SideChat";
import { useNewChat } from "../hooks/useNewChat";
import { useTaskComposer } from "../hooks/useTaskComposer";
import { isSendingAction } from "../task-activity";
import { useBackLayer } from "../hooks/useBackLayer";
import { TerminalsView } from "./Terminals";
import { stopTaskTurn } from "../task-stop";
import { mutateTask, useTaskMutations } from "../task-mutations";
import { ConversationDock, ConversationWelcome } from "@/design-system/product/ConversationDock";
import { hasDeliveryMenu, SendControl } from "./SendControl";
import { MessageQueue as QueuePanel, queueEditControls } from "@/design-system/product/MessageQueue";
import { useUpdateState } from "../update-state";
import type { DeliveryControls } from "@/design-system/product/MessageQueue";
import { useMessageRetry } from "../message-retry";
import { useEffect, useMemo, useRef, useState } from "react";
import { isPinkyThreadId, AGENT_NAMES, usesTemporaryCodexThread, projectConversation, type PinkyReplyTarget, isClosedTaskStatus, isPinkyHome, needsTaskAttention, type TaskState } from "@palmagent/shared";
import { notifyConversation } from "../conversation-notifications";
import { Archive, Folder, Minimize2, Gamepad2, ListTodo, ListTree, Info, SquarePen, Trash2, Terminal, MessageCircle } from "lucide-react";
import { openAllTasks } from "../session-search";
import { useAppNavigation } from "./AppNavigation";

import { ConfirmDialog } from "@/design-system/patterns/ConfirmDialog";
import { Dialog, DialogContent } from "./ui/dialog";
import { Button, IconButton } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { useRepos } from "../hooks/useRepos";
import { useTaskStream } from "../hooks/useTaskStream";
import { newTaskPath, spaceLabel } from "../space-context";
import { navigate } from "../router";
import { Feedback } from "@/design-system/patterns/Feedback";
import { DraftFailure } from "@/design-system/product/ConversationFeedback";
import { useUpdateFeedback } from "./update-feedback-context";
import { AppBar, ConnPill, useOffline } from "./AppShell";
import { PinkyReplyPreview } from "@/design-system/product/PinkyReplyPreview";
import { PinkyMessageReminder } from "./PinkyReminder";
import { PinkyReplyHistory } from "./PinkyReplyHistory";
import { isPinkyReminderCommand } from "../pinky-reminder-command";
import { pinkyConversation } from "../pinky-replies";
import { Composer } from "./Composer";
import { permissionLabel } from "./AgentSettings";
import { AgentTag, StatusBadge } from "./chips";
import { PrList } from "./PrChip";
import { ExecutionRecords } from "./ExecutionRecords";
import { EventLog } from "./EventLog";
import { QuestionCard } from "@/design-system/product/Question";
import { SessionHandoff } from "./SessionHandoff";
import { Alert } from "./ui/alert";
import { SessionActionsMenu } from "./SessionActionsMenu";
import { sessionLabel, sessionQualifiers, taskTitle } from "@/lib/task-title";
import { TaskStatusline } from "./TaskStatusline";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "./ui/sheet";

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
    sendError, dismissSendError, reply, setReply, catalog, activity, busy, compose, setCompose, skills, setSkills, editSkills, setEditSkills,
    edit, editText, setEditText, att, draftReady, deliveryMode, setDeliveryMode, confirmedQueue,
    queue, pendingDeliveries, displayedQueue, resumeDisabled, localOwner, status,
    running, placeholder, awaiting, answering, composeMode, settingsReadOnly, displayedModel,
    displayedEffort, setModel, setEffort, permission, setPermission, primaryAction,
    canCancel, canArchive, startEdit, endEdit, send, choosePinkyOption, queueAction, cancel, resume, answer, approve,
  } = useTaskComposer(taskId, task, !inPinky);
  const updating = useUpdateFeedback();
  const offline = useOffline();
  const historyWaiting = history.initial.status === "paused" || history.earlier.status === "paused";
  const reconnecting = task?.sessionControl?.owner === "shared" && task.sessionControl.connection !== "connected";
  const showSessionWait = reconnecting && (inPinky || !(updating || offline || historyWaiting || messageRetry));
  const compaction = useContextCompaction(task, confirmedQueue, busy || !!edit, () => setCompose(current => current.trim() === "/compact" ? "" : current));
  const compactionLabel = compaction.running
    ? activity.stopping ? "Stopping compaction" : status === "queued" ? "Waiting to compact context" : "Compacting context"
    : activity.kind === "compact" ? activity.label : undefined;
  const cardOwnsAction = awaiting && (activity.kind === "approve" || activity.kind === "deny")
    || answering && (activity.kind === "answer" || activity.kind === "skipQuestion");
  const editor = edit && queueEditControls({
    busy, expired: edit.expired, finish: endEdit,
    canSave: draftReady,
  });
  const submit = () => {
    if (!reply && !edit && compose.trim() === "/compact") { compaction.request("command"); return; }
    const command = !inPinky && !edit && task?.agent === "codex" && sideChatCommand(compose);
    if (command) {
      sideReturnToComposer.current = true;
      setTerminalOpen(false);
      void side.show(command[1]?.trim());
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
          {navigation?.desktop && <Button variant="ghost" shape="pill" className="@max-[30rem]/appbar:px-3" aria-label="All tasks" title="All tasks, including archived"
            onClick={() => openAllTasks(navigation.desktopSidebar)}><ListTodo /><span className="@max-[30rem]/appbar:sr-only">All tasks</span></Button>}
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

      <ConversationBody starting={creating && !newChat.preview} notice={localOwner ? <Alert className="mx-3 my-2 w-auto">{task?.sessionControl?.error ?? (task?.sessionControl?.owner === "returning" ? "Live preview of saved messages. Keep working in your local CLI, or close it to continue here." : "This session is controlled in a local shell. Use dispatch there to preview new messages here.")}</Alert>
        : showSessionWait && (inPinky ? <Alert className="mx-3 my-2 w-auto"><Pending>Reconnecting to your Codex session. Your draft is saved.</Pending>{task.sessionControl?.error && <p>{task.sessionControl?.error}</p>}</Alert>
          : <div className="mx-4 my-2 text-sm text-muted-foreground">
            <Feedback state="pending">Reconnecting to your Codex session. Your draft is saved.</Feedback>
            {task.sessionControl?.error && <p className="wrap-anywhere">{task.sessionControl?.error}</p>}
          </div>)}>
        <PinkyChatActions.Provider value={inPinky ? { decisions, thread: task, projects, archiveSubject,
          choose, conversation, openReplies: !busy && !edit ? openReplies : undefined,
          reply: task && !localOwner && !isClosedTaskStatus(task.status) && !busy && !edit ? selectReply : undefined } : undefined}><EventLog indexSlot={indexSlot} taskId={existingId} legacyPinky={legacyPinky} worktreePath={task?.worktreePath} log={log} transcript={transcript} live={running && !compaction.running} blocked={status === "awaiting_input" || status === "awaiting_approval"} history={history}
          activeQuestionId={answering ? task?.pendingInput?.requestId : undefined}
          approval={awaiting && !localOwner ? { request: task?.pendingApproval, busy: busy || (task?.sessionControl?.owner === "shared" && task.sessionControl.connection !== "connected"), action: activity.kind, onDecision: approve } : undefined}
          empty={creating ? <ConversationWelcome title={inPinky ? (ko ? "무엇을 도와드릴까요?" : "What’s on your mind?") : "What should we work on?"} /> : undefined}
          initialTask={showingFirstMessage ? undefined : task}
          delivery={{ ...delivery, waitingForConnection: !!messageRetry, pendingHint: messageRetry ? undefined : delivery.pendingHint }} /></PinkyChatActions.Provider>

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
            {compaction.error && !creating && !inPinky && <Feedback state="error" className="rounded-2xl bg-background"
              retry={!compaction.unavailable ? { busy: false, onRetry: compaction.retry } : undefined}>{compaction.error}</Feedback>}
            {compaction.error && !creating && inPinky && <Alert variant="destructive" className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-words text-sm">{compaction.error}</span>
              <Button variant="ghost" size="sm" disabled={!!compaction.unavailable} onClick={compaction.retry}>Retry</Button>
            </Alert>}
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
            compact={!!inPinky} usage={statusline} target={task && { taskId, repoId: task.repoId }} skills={edit ? editSkills : skills} onSkillsChange={edit ? setEditSkills : setSkills}
            voiceScope={`${taskId}:${edit?.id ?? reply?.key ?? "draft"}`} id={`task-compose-${taskId}`} label={ko ? "메시지" : "Message"} value={edit ? editText : compose}
            onChange={edit ? setEditText : sendError ? value => { dismissSendError(); setCompose(value); } : setCompose} busy={busy} disabled={!composeMode && !edit && !compaction.running} attachments={att}
            placeholder={reply && !edit ? (ko ? "답장 쓰기…" : "Write a reply…") : inPinky && !edit ? (ko ? "Pinky에게 메시지 보내기…" : "Message Pinky…") : placeholder}
            onStop={primaryAction === "stop" ? stop : undefined} stopping={!!activity.stopping}
            stopLabel={compaction.running ? (ko ? "컨텍스트 압축 중지" : "Stop compaction") : (ko ? "중지" : "Stop")}
            action={reply ? (ko ? "답장 보내기" : "Send reply") : (ko ? "보내기" : "Send now")} settingsReadOnly={settingsReadOnly}
            onSend={submit} sendDisabled={!!reply && !composeMode || editor?.sendDisabled}
            commandActive={!edit && (inPinky && isPinkyReminderCommand(compose) || !reply && (compose.trim() === "/compact" || !inPinky && task?.agent === "codex" && !!sideChatCommand(compose)))}
            header={editor?.header}
            controls={editor ? editor.controls : hasDeliveryMenu(inPinky ? "pinky" : "task", primaryAction) ? <SendControl mode={deliveryMode} onMode={setDeliveryMode} onSend={submit} disabled={busy}
                  sendDisabled={!composeMode || !draftReady} /> : undefined}
            description={description} settings={settings} />)}
        </ConversationDock>
      </ConversationBody>
      {creating && newChat.picker}
    </ConversationScreen>
  );
}

// Destructive lifecycle actions stay in the overflow menu; Stop stays beside the current input.
function TaskActionsMenu({
  task,
  archiveSubject,
  busy,
  canCancel,
  canArchive,
  triggerRef,
  onNewTask,
  onDetails,
  onRecords,
  onCancel,
  onArchive,
  onTerminal,
  onCompact,
  compactReason,
  onSideChat,
  sideChatActive,
  sideChatUnread,
}: {
  task: TaskState;
  archiveSubject(task: TaskState): string;
  busy: boolean;
  canCancel: boolean;
  canArchive: boolean;
  triggerRef: { current: HTMLButtonElement | null };
  onNewTask?: () => void;
  onDetails: () => void;
  onRecords: () => void;
  onCancel: () => void;
  onArchive: () => void;
  onTerminal: () => void;
  onCompact: () => void;
  compactReason?: string;
  onSideChat: () => void;
  sideChatActive: boolean;
  sideChatUnread: boolean;
}) {
  const ko = usePinkyLanguage() === "ko";
  const mutationPending = useTaskMutations().get(task.taskId)?.pending;
  const [confirm, setConfirm] = useState<"cancel" | "archive" | null>(null);

  return (
    <>
      <SessionActionsMenu task={task} label={task.origin === "pinky" ? (ko ? "대화 관리" : "Manage conversation") : undefined} renameDisabled={busy} triggerRef={triggerRef} notification={sideChatUnread ? "Side chat has a new reply" : undefined} lifecycle={<>
        <OpenOverlayItem disabled={busy || !canArchive || mutationPending} onOpen={() => setConfirm("archive")}>
          <Archive />{ko ? "보관" : "Archive"}
        </OpenOverlayItem>
        <OpenOverlayItem variant="destructive" disabled={busy || !canCancel || mutationPending} onOpen={() => setConfirm("cancel")}>
          <Trash2 />{ko ? "취소…" : "Cancel…"}
        </OpenOverlayItem>
      </>}>
        {onNewTask && <DropdownMenuItem className="min-[22rem]:hidden" onSelect={onNewTask}><SquarePen />New task</DropdownMenuItem>}
        {task.origin !== "pinky" && task.agent === "codex" && <OpenOverlayItem disabled={!task.sessionId || ["archived", "cancelled"].includes(task.status)} onOpen={onSideChat}>
          <MessageCircle /><span>{sideChatActive ? "Resume side chat" : "Side chat"}</span>
          {sideChatUnread && <span className="ml-auto text-xs text-muted-foreground">New reply</span>}
        </OpenOverlayItem>}
        {!usesTemporaryCodexThread(task) && <DropdownMenuItem disabled={!!compactReason} onSelect={onCompact}>
          <Minimize2 />
          <span className="flex min-w-0 flex-col">
            <span>{ko ? "컨텍스트 압축" : "Compact context"}</span>
            {compactReason && <span className="max-w-56 whitespace-normal text-xs text-muted-foreground">{compactReason}</span>}
          </span>
        </DropdownMenuItem>}
        {!isPinkyThreadId(task.taskId) && <OpenOverlayItem disabled={busy} onOpen={onTerminal}><Terminal />{ko ? "터미널 열기" : "Open terminal"}</OpenOverlayItem>}
        <OpenOverlayItem onOpen={onRecords}><ListTree />{ko ? "실행 기록" : "Execution records"}</OpenOverlayItem>
        <OpenOverlayItem onOpen={onDetails}><Info />{ko ? "세션 정보" : "Session details"}</OpenOverlayItem>
      </SessionActionsMenu>

      <ConfirmDialog open={confirm === "cancel"} onOpenChange={(o) => !o && setConfirm(null)}
        returnFocus={triggerRef}
        title="Cancel this task?"
        description={<>This kills the running turn. Its worktree is removed after any open terminals close. The work in progress
              cannot be resumed. This can't be undone.</>}
        cancel="Keep" confirm="Cancel task"
        destructive onConfirm={onCancel} />

      {confirm === "archive" && <ArchiveTaskDialog subject={archiveSubject(task)} triggerRef={triggerRef} disabled={busy || !canArchive || !!mutationPending}
        onArchive={onArchive} onClose={() => setConfirm(null)} />}
    </>
  );
}
