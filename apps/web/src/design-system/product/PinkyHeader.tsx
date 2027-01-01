import { usePinkyLanguage } from "@/pinky-language";
import { IconButton } from "@/shared/ui/button";
import { DropdownMenu, DropdownMenuTrigger } from "@/shared/ui/dropdown-menu";
import { ActionMenu, OpenOverlayItem } from "@/shared/ui/patterns/ActionMenu";
import type { ReactNode, RefObject } from "react";
import { Ellipsis, Search, Sparkles } from "lucide-react";
import { CenteredHeader } from "@/shared/ui/patterns/Page";

export function PinkyHeader({ title, activity, leading, trailing, status, floating, as: Heading = "h1" }: {
  title: string; activity?: ReactNode; leading?: ReactNode; trailing?: ReactNode; status?: ReactNode; floating?: boolean; as?: "h1" | "h2";
}) {
  return <CenteredHeader floating={floating} leading={leading} trailing={trailing}>
    <Heading className="flex min-w-0 max-w-full items-center gap-2 text-base font-semibold">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles aria-hidden className="size-4" /></span>
      {activity ?? <span className="truncate">{title}</span>}
    </Heading>
    {status}
  </CenteredHeader>;
}

export function PinkyMenu({ trigger, panelOpen, onSearch, children }: {
  trigger: RefObject<HTMLButtonElement | null>; panelOpen: boolean; onSearch?(): void; children?: ReactNode;
}) {
  const ko = usePinkyLanguage() === "ko";
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><IconButton ref={trigger} aria-label={ko ? "Pinky 메뉴" : "Pinky menu"}><Ellipsis /></IconButton></DropdownMenuTrigger>
    {/* An exiting menu can dismiss a freshly reopened one after the sheet returns focus. */}
    {!panelOpen && <ActionMenu>
      {onSearch && <OpenOverlayItem onOpen={onSearch}><Search />{ko ? "메시지 검색" : "Search messages"}</OpenOverlayItem>}
      {children}
    </ActionMenu>}
  </DropdownMenu>;
}
