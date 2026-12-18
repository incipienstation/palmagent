import { TaskTitleGroup } from "./TaskTitle";
import { BackButton } from "@/design-system/patterns/BackButton";
import { OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { ListState, LoadError, Status } from "@/design-system/patterns/ViewState";
import { Page, CenteredHeader } from "@/design-system/patterns/Page";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AGENT_NAMES, isClosedTaskStatus, isPinkyHome, taskTitle, type TaskState } from "@palmagent/shared";
import { usePinkyBrain } from "../pinky-preference";
import { Bell, Brain, Ellipsis, History, MessagesSquare, SlidersHorizontal, Sparkles, SquarePen, UserRound } from "lucide-react";
import { useNewChat } from "../hooks/useNewChat";
import { usePinkyHome, usePinkyThreads } from "../hooks/remote-operations";
import { goBackTo, navigate } from "../router";
import { ReconnectStatus } from "./AppShell";
import { useAppNavigation } from "./AppNavigation";
import type { ConnState } from "../hooks/useInbox";
import { AgentSettingsSheetContent, type AgentSettingsProps } from "./AgentSettings";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyAccountSheet } from "./PinkyAccountSheet";
import { PinkyReminder } from "./PinkyReminder";
import { PinkyCheckIns } from "./PinkyCheckIns";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { compactActivityTime } from "../format";
import { duplicateLabels } from "../lib/duplicate-labels";
import { NavigationEntry, NavigationList } from "./NavigationSection";
import { SessionEntry } from "@/design-system/product/SessionEntry";
import { Button, IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

export function PinkyHome() {
  const ko = usePinkyLanguage() === "ko";
  const threads = usePinkyThreads(true);
  const existing = threads.isFetchedAfterMount ? threads.data?.find(t => isPinkyHome(t.taskId) && !isClosedTaskStatus(t.status)) : undefined;
  const setup = useNewChat(!existing, undefined, undefined, true);
  const settings = setup.pinkySettings;
  const opening = usePinkyHome(settings, threads.isFetchedAfterMount && threads.isSuccess && !existing);
  const id = existing?.taskId ?? opening.data?.taskId;
  useEffect(() => {
    if (id && location.hash === "#/pinky") navigate("/pinky/" + encodeURIComponent(id), { replace: true, preserveLayers: true });
  }, [id]);
  return <Page width="room"><PinkyRoomHeader title="Pinky" /><div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
    {threads.isError || opening.isError ? <LoadError busy={threads.isFetching || opening.isFetching} label={ko ? "다시 시도" : "Try again"}
      onRetry={() => void (threads.isError ? threads.refetch() : opening.refetch())}>
      {ko ? "대화를 열 수 없어요." : "Couldn’t open the conversation."}
    </LoadError>
      : threads.isFetchedAfterMount && threads.isSuccess && !existing && !settings ? <>{setup.workspace}{setup.notices}</> : <Status pending>{ko ? "대화 여는 중…" : "Opening chat…"}</Status>}
  </div></Page>;
}

export function PinkyRoomHeader({ title, conn, children, activity, nested }: { title: string; nested?: boolean; activity?: ReactNode; conn?: ConnState; children?: ReactNode }) {
  const navigation = useAppNavigation();
  const ko = usePinkyLanguage() === "ko";
  return <CenteredHeader className="pt-[calc(.375rem+var(--safe-top))] pb-1" trailing={children}
    leading={nested && navigation && !navigation.desktop && <BackButton aria-label={ko ? "뒤로" : "Back"} onClick={() => goBackTo("/pinky")} />}>
    <h1 className="flex min-w-0 max-w-full items-center gap-2 text-base font-semibold">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles aria-hidden className="size-4" /></span>
      {activity ?? <span className="truncate">{title}</span>}
    </h1>
    {conn && <ReconnectStatus conn={conn} />}
  </CenteredHeader>;
}

export function PinkyRoomMenu({ task, trigger, settings, description, settingsDisabled, busy, draftAccount, manage }: {
  task?: TaskState; settings: AgentSettingsProps; description: string; settingsDisabled: boolean; busy: boolean;
  trigger: RefObject<HTMLButtonElement | null>; draftAccount?: ReactNode; manage?: (leaveHistory: () => void) => ReactNode;
}) {
  const ko = usePinkyLanguage() === "ko";
  const [brain, selectBrain] = usePinkyBrain();
  const brainOptions = [
    ["chat", ko ? "채팅 계정 사용" : "Use chat account"],
    ["codex", "Codex · Local"],
    ["claude", "Claude · Local"],
  ] as const;
  const leavingHistory = useRef(false);
  const [panel, setPanel] = useState<"history" | "account" | "settings" | "reminders" | "brain" | null>(null);
  const close = () => setPanel(null);
  const go = (path: string) => { close(); navigate(path); };
  const closed = task && isClosedTaskStatus(task.status);
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><IconButton ref={trigger} aria-label={ko ? "Pinky 메뉴" : "Pinky menu"}><Ellipsis /></IconButton></DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={event => { if (panel) event.preventDefault(); }}>
        {task && <DropdownMenuItem onSelect={() => setPanel("reminders")}><Bell />{ko ? "리마인더" : "Reminders"}</DropdownMenuItem>}
        {task && !closed && isPinkyHome(task.taskId) && <PinkyCheckIns task={task} />}
        <DropdownMenuItem onSelect={() => setPanel("history")}><History />{ko ? "대화 기록" : "Conversation history"}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={busy || closed} onSelect={() => setPanel("brain")}>
          <Brain />Pinky Brain<span className="ml-auto text-xs text-muted-foreground">{brainOptions.find(([id]) => id === brain)?.[1]}</span>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy || closed || !task && !draftAccount} onSelect={() => setPanel("account")}><UserRound />{ko ? "코딩 에이전트 및 계정" : "Coding agent & account"}</DropdownMenuItem>
        <DropdownMenuItem disabled={settingsDisabled} onSelect={() => setPanel("settings")}><SlidersHorizontal />{ko ? "모델 및 권한" : "Model & permissions"}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Sheet open={panel === "history"} onOpenChange={open => { if (!open) close(); }}>
      <SheetContent aria-describedby={undefined} returnFocus={trigger} onCloseAutoFocus={event => {
        if (leavingHistory.current) { event.preventDefault(); leavingHistory.current = false; }
      }}>
        <SheetHeader><SheetTitle>{ko ? "대화 기록" : "Conversation history"}</SheetTitle></SheetHeader>
        <SheetBody>
          <div className="mb-2 flex items-center justify-between gap-2">
            <Button variant="outline" onClick={() => go("/pinky/new")}><SquarePen />{ko ? "새 대화" : "New conversation"}</Button>
            {manage?.(() => { leavingHistory.current = true; close(); })}
          </div>
          {panel === "history" && <NavigationList><PinkyThreadList current={task?.taskId} onNavigate={go} /></NavigationList>}
        </SheetBody>
      </SheetContent>
    </Sheet>
    {task && panel === "reminders" && <PinkyReminder task={task} open onOpenChange={open => { if (!open) close(); }} trigger={trigger} />}
    {task && panel === "account" && <PinkyAccountSheet task={task} trigger={trigger} onClose={close} />}
    {!task && <Sheet open={panel === "account"} onOpenChange={open => { if (!open) close(); }}>
      <SheetContent aria-describedby={undefined} returnFocus={trigger}>
        <SheetHeader><SheetTitle>{ko ? "코딩 에이전트 및 계정" : "Coding agent & account"}</SheetTitle></SheetHeader><SheetBody>{draftAccount}</SheetBody>
      </SheetContent>
    </Sheet>}
    <Sheet open={panel === "brain"} onOpenChange={open => { if (!open) close(); }}>
      <SheetContent aria-describedby={undefined} returnFocus={trigger}>
        <SheetHeader><SheetTitle>Pinky Brain · Beta</SheetTitle></SheetHeader>
        <SheetBody>
          <p className="mb-3 text-sm text-muted-foreground">{ko
            ? "Pinky는 항상 Brain을 사용해요. 이 기기에서 선택한 계정에 최근 대화가 전달돼요. 긴 작업은 채팅의 코딩 에이전트가 처리해요."
            : "Pinky always uses Brain. The account selected on this device receives recent messages. The chat’s coding agent handles long jobs."}</p>
          {brain === "chat" && settings.agent === "antigravity" && <p role="alert" className="mb-3 text-sm">
            {ko ? "Brain에 사용할 로컬 계정을 선택해 주세요." : "Choose a local account for Brain."}
          </p>}
          <OptionList label="Pinky Brain">
            {brainOptions.map(([id, label]) => <OptionItem key={id} label={label} selected={brain === id}
              disabled={id === "chat" && settings.agent === "antigravity"} onSelect={() => { selectBrain(id); close(); }} />)}
          </OptionList>
        </SheetBody>
      </SheetContent>
    </Sheet>
    <Sheet open={panel === "settings"} onOpenChange={open => { if (!open) close(); }} autoFocus>
      <AgentSettingsSheetContent title={ko ? "모델 및 권한" : "Model & permissions"} settings={settings} description={description} returnFocus={trigger} />
    </Sheet>
  </>;
}

export function PinkyThreadList({ current, onNavigate }: { current?: string; onNavigate(path: string): void }) {
  const ko = usePinkyLanguage() === "ko";
  const threads = usePinkyThreads(true);
  const recent = (threads.data ?? []).filter(t => !isPinkyHome(t.taskId) || isClosedTaskStatus(t.status))
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  const now = Date.now();
  const details = duplicateLabels(recent, t => t.taskId, taskTitle,
    t => compactActivityTime(t.lastActivityAt, { now }), t => AGENT_NAMES[t.agent]);
  return <>
    <NavigationEntry current={!!current && isPinkyHome(current) && !recent.some(t => t.taskId === current)} start={<MessagesSquare />} onClick={() => onNavigate("/pinky")}>
      {ko ? "기본 대화" : "Main chat"}
    </NavigationEntry>
    <ListState compact hasRows={!!recent.length} loading={threads.isPending} label={ko ? "대화 불러오는 중" : "Loading threads"}
      error={threads.isError && <LoadError busy={threads.isFetching} label={ko ? "대화 다시 불러오기" : "Retry loading threads"}
        onRetry={() => void threads.refetch()}>{ko ? "대화를 불러올 수 없어요." : "Couldn’t load threads."}</LoadError>} />
    <TaskTitleGroup tasks={recent}>
      {recent.map(t => <SessionEntry key={t.taskId} task={t} current={current === t.taskId}
        description={details.get(t.taskId)} onClick={() => onNavigate("/pinky/" + encodeURIComponent(t.taskId))} />)}
    </TaskTitleGroup>
  </>;
}
