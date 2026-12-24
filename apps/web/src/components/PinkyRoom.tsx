import { PinkyHeader } from "@/design-system/product/PinkyHeader";
import { BackButton } from "@/design-system/patterns/BackButton";
import { LoadError, Status } from "@/design-system/patterns/Feedback";
import { Page } from "@/design-system/patterns/Page";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { AGENT_NAMES, isClosedTaskStatus, isPinkyHome, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import type { ActivityControls } from "./PinkyActivity";
import { Bell, BookMarked, Ellipsis, Search, UserRound } from "lucide-react";
import { useNewChat } from "../hooks/useNewChat";
import { usePinkyHome, useCurrentPinkyHome } from "../hooks/remote-operations";
import { goBackTo, navigate } from "../router";
import { ReconnectStatus } from "./AppShell";
import { useAppNavigation } from "./AppNavigation";
import type { ConnState } from "../hooks/useInbox";
import type { AgentSettingsProps } from "./AgentSettings";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyAccountSheet } from "./PinkyAccountSheet";
import { PinkyReminder } from "./PinkyReminder";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { PinkyMemorySheet } from "./PinkyMemorySheet";
import { PinkyMessageSearch } from "./PinkyMessageSearch";
import { IconButton } from "./ui/button";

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
  return <Page width="room"><PinkyHeader title="Pinky" floating={false} /><div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
    {home.isError || opening.isError ? <LoadError busy={home.isFetching || opening.isFetching} label={ko ? "다시 시도" : "Try again"}
      onRetry={() => void (home.isError ? home.refetch() : opening.refetch())}>
      {ko ? "대화를 열 수 없어요." : "Couldn’t open the conversation."}
    </LoadError>
      : home.isFetchedAfterMount && home.isSuccess && !existing && !settings ? <>{setup.workspace}{setup.notices}</> : <Status pending>{ko ? "대화 여는 중…" : "Opening chat…"}</Status>}
  </div></Page>;
}

export function PinkyRoomHeader({ title, conn, children, activity, nested }: { title: string; nested?: boolean; activity?: ReactNode; conn?: ConnState; children?: ReactNode }) {
  const navigation = useAppNavigation();
  const ko = usePinkyLanguage() === "ko";
  return <PinkyHeader title={title} activity={activity} trailing={children}
    status={conn && <ReconnectStatus conn={conn} />}
    leading={nested && navigation && !navigation.desktop && <BackButton aria-label={ko ? "뒤로" : "Back"} onClick={() => goBackTo("/pinky")} />} />;
}

export function PinkyRoomMenu({ task, controls, trigger, settings, description, settingsDisabled, busy, onReply }: {
  task?: TaskState; controls: ActivityControls; settings: AgentSettingsProps; description: string; settingsDisabled: boolean; busy: boolean;
  trigger: RefObject<HTMLButtonElement | null>; onReply?: (target: PinkyReplyTarget) => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const [panel, setPanel] = useState<"search" | "account" | "reminders" | "memory" | null>(null);
  const close = () => setPanel(null);
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><IconButton ref={trigger} aria-label={ko ? "Pinky 메뉴" : "Pinky menu"}><Ellipsis /></IconButton></DropdownMenuTrigger>
      {/* A closing menu can reclaim focus from a sheet or its trigger during a quick reopen. */}
      {!panel && <DropdownMenuContent>
        {task && <DropdownMenuItem onSelect={() => setPanel("search")}><Search />{ko ? "메시지 검색" : "Search messages"}</DropdownMenuItem>}
        {task && <DropdownMenuItem onSelect={() => setPanel("reminders")}><Bell />{ko ? "리마인더" : "Reminders"}</DropdownMenuItem>}
        {task && isPinkyHome(task.taskId) && <DropdownMenuItem onSelect={() => setPanel("memory")}><BookMarked />{ko ? "기억" : "Memory"}</DropdownMenuItem>}
        {task && !isClosedTaskStatus(task.status) && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPanel("account")}>
            <UserRound />{ko ? "에이전트 및 계정" : "Agent & account"}
            <span className="ml-auto max-w-32 truncate pl-2 text-xs text-muted-foreground">
              {AGENT_NAMES[task.agent]} · {task.sessionControl?.accountName || (ko ? "로컬" : "Local")}
            </span>
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>}
    </DropdownMenu>
    {task && panel === "memory" && <PinkyMemorySheet trigger={trigger} onClose={close} />}
    {task && panel === "search" && <PinkyMessageSearch room={task.taskId} trigger={trigger} onClose={close} onReply={onReply} />}
    {task && panel === "reminders" && <PinkyReminder task={task} open onOpenChange={open => { if (!open) close(); }} trigger={trigger} />}
    {task && panel === "account" && <PinkyAccountSheet task={task} trigger={trigger} controls={controls}
      settings={settings} description={description} settingsDisabled={settingsDisabled} busy={busy} onClose={close} />}
  </>;
}
