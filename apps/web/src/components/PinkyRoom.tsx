import { OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { LoadError, Status } from "@/design-system/patterns/ViewState";
import { Page, CenteredHeader } from "@/design-system/patterns/Page";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { AGENT_NAMES, isClosedTaskStatus, isPinkyHome, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import { usePinkyBrain } from "../pinky-preference";
import { Bell, Brain, Ellipsis, Info, ChevronLeft, ListTree, Search, SlidersHorizontal, Sparkles, UserRound } from "lucide-react";
import { useNewChat } from "../hooks/useNewChat";
import { usePinkyHome, useCurrentPinkyHome } from "../hooks/remote-operations";
import { goBack, navigate } from "../router";
import { ReconnectStatus } from "./AppShell";
import { useAppNavigation } from "./AppNavigation";
import type { ConnState } from "../hooks/useInbox";
import { AgentSettingsSheetContent, type AgentSettingsProps } from "./AgentSettings";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyAccountSheet } from "./PinkyAccountSheet";
import { PinkyReminder } from "./PinkyReminder";
import { PinkyCheckIns } from "./PinkyCheckIns";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { PinkyMessageSearch } from "./PinkyMessageSearch";
import { IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

export function PinkyHome() {
  const ko = usePinkyLanguage() === "ko";
  const home = useCurrentPinkyHome();
  const existing = home.isFetchedAfterMount ? home.data : undefined;
  const setup = useNewChat(!existing, undefined, undefined, true);
  const settings = setup.pinkySettings;
  const opening = usePinkyHome(settings, home.isFetchedAfterMount && home.isSuccess && !existing);
  const id = existing?.taskId ?? opening.data?.taskId;
  useEffect(() => {
    if (id && (location.hash === "#/pinky" || location.hash === "#/pinky/new")) navigate("/pinky/" + encodeURIComponent(id), { replace: true, preserveLayers: true });
  }, [id]);
  return <Page width="room"><PinkyRoomHeader title="Pinky" /><div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
    {home.isError || opening.isError ? <LoadError busy={home.isFetching || opening.isFetching} label={ko ? "다시 시도" : "Try again"}
      onRetry={() => void (home.isError ? home.refetch() : opening.refetch())}>
      {ko ? "대화를 열 수 없어요." : "Couldn’t open the conversation."}
    </LoadError>
      : home.isFetchedAfterMount && home.isSuccess && !existing && !settings ? <>{setup.workspace}{setup.notices}</> : <Status pending>{ko ? "대화 여는 중…" : "Opening chat…"}</Status>}
  </div></Page>;
}

export function PinkyRoomHeader({ title, conn, children, activity }: { title: string; activity?: ReactNode; conn?: ConnState; children?: ReactNode }) {
  const navigation = useAppNavigation();
  const ko = usePinkyLanguage() === "ko";
  return <CenteredHeader className="pt-[calc(.375rem+var(--safe-top))] pb-1" trailing={children}
    leading={navigation && !navigation.desktop && <IconButton aria-label={ko ? "뒤로" : "Back"} onClick={goBack}><ChevronLeft /></IconButton>}>
    <h1 className="flex min-w-0 max-w-full items-center gap-2 text-base font-semibold">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles aria-hidden className="size-4" /></span>
      {activity ?? <span className="truncate">{title}</span>}
    </h1>
    {conn && <ReconnectStatus conn={conn} />}
  </CenteredHeader>;
}

export function PinkyRoomMenu({ task, trigger, settings, description, settingsDisabled, busy, onDetails, onRecords, onReply }: {
  task?: TaskState; settings: AgentSettingsProps; description: string; settingsDisabled: boolean; busy: boolean;
  trigger: RefObject<HTMLButtonElement | null>; onDetails(): void; onRecords(): void; onReply?: (target: PinkyReplyTarget) => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const [brain, selectBrain] = usePinkyBrain();
  const brainOptions = [
    ["chat", ko ? "채팅 계정 사용" : "Use chat account"],
    ["codex", "Codex · Local"],
    ["claude", "Claude · Local"],
  ] as const;
  const [panel, setPanel] = useState<"search" | "account" | "settings" | "reminders" | "brain" | null>(null);
  const close = () => setPanel(null);
  const closed = task && isClosedTaskStatus(task.status);
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><IconButton ref={trigger} aria-label={ko ? "Pinky 메뉴" : "Pinky menu"}><Ellipsis /></IconButton></DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={event => { if (panel) event.preventDefault(); }}>
        {task && (!isPinkyHome(task.taskId) || closed) && <DropdownMenuItem onSelect={() => navigate("/pinky")}><ChevronLeft />{ko ? "Pinky로 돌아가기" : "Return to Pinky"}</DropdownMenuItem>}
        {task && <DropdownMenuItem onSelect={() => setPanel("search")}><Search />{ko ? "메시지 검색" : "Search messages"}</DropdownMenuItem>}
        {task && <DropdownMenuItem onSelect={() => setPanel("reminders")}><Bell />{ko ? "리마인더" : "Reminders"}</DropdownMenuItem>}
        {task && !closed && isPinkyHome(task.taskId) && <PinkyCheckIns task={task} />}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={busy || closed} onSelect={() => setPanel("brain")}>
          <Brain />Pinky Brain<span className="ml-auto text-xs text-muted-foreground">{brainOptions.find(([id]) => id === brain)?.[1]}</span>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy || closed || !task} onSelect={() => setPanel("account")}><UserRound />{ko ? "코딩 에이전트 및 계정" : "Coding agent & account"}</DropdownMenuItem>
        <DropdownMenuItem disabled={settingsDisabled} onSelect={() => setPanel("settings")}><SlidersHorizontal />{ko ? "모델 및 권한" : "Model & permissions"}</DropdownMenuItem>
        {task && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onDetails}><Info />{ko ? "세션 정보" : "Session details"}</DropdownMenuItem>
          <DropdownMenuItem onSelect={onRecords}><ListTree />{ko ? "실행 기록" : "Execution records"}</DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
    {task && panel === "search" && <PinkyMessageSearch room={task.taskId} trigger={trigger} onClose={close} onReply={onReply} />}
    {task && panel === "reminders" && <PinkyReminder task={task} open onOpenChange={open => { if (!open) close(); }} trigger={trigger} />}
    {task && panel === "account" && <PinkyAccountSheet task={task} trigger={trigger} onClose={close} />}
    <Sheet open={panel === "brain"} onOpenChange={open => { if (!open) close(); }}>
      <SheetContent aria-describedby={undefined} returnFocus={trigger}>
        <SheetHeader><SheetTitle>Pinky Brain · Beta</SheetTitle></SheetHeader>
        <SheetBody>
          <p className="mb-3 text-sm text-muted-foreground">{ko
            ? "Pinky는 항상 Brain을 사용해요. 선택한 계정에 최근 대화와 필요할 때 검색한 이전 메시지가 전달돼요. 긴 작업은 채팅의 코딩 에이전트가 처리해요."
            : "Pinky always uses Brain. The selected account receives recent messages and relevant earlier messages retrieved on demand. The chat’s coding agent handles long jobs."}</p>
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
