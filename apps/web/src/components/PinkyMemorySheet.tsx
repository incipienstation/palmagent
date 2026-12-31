import { Trash2 } from "lucide-react";
import { DetailRows } from "@/design-system/patterns/Detail";
import { ActionFeedback, Status } from "@/design-system/patterns/Feedback";
import { Item } from "@/design-system/primitives/Item";
import { Inline, Text } from "@/design-system/primitives/layout";
import { ViewState } from "@/design-system/patterns/ViewState";
import { useReadError } from "@/hooks/useReadError";
import { useState, type RefObject } from "react";
import { usePinkyMemory } from "../hooks/remote-operations";
import { usePinkyLanguage } from "../pinky-language";
import { Button, IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

export function PinkyMemorySheet({ trigger, onClose }: {
  trigger: RefObject<HTMLButtonElement | null>; onClose(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const { state, change } = usePinkyMemory();
  const [confirm, setConfirm] = useState<number>();
  const readError = useReadError(state);
  const data = state.data;
  const kinds = ko ? { preference: "선호", decision: "결정", knowledge: "지식", commitment: "약속" }
    : { preference: "Preference", decision: "Decision", knowledge: "Knowledge", commitment: "Commitment" };

  return <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent aria-describedby={undefined} returnFocus={trigger}>
      <SheetHeader><SheetTitle closeLabel={ko ? "닫기" : "Close"}>{ko ? "기억" : "Memory"}</SheetTitle></SheetHeader>
      <SheetBody>
        <ViewState compact pending={state.isFetching} loaded={!!data} hasRows={!!data} label={ko ? "기억 불러오는 중" : "Loading memory"}
          error={readError && (ko ? "기억을 불러올 수 없어요." : "Couldn’t load memory.")}
          retry={{ busy: state.isFetching, label: ko ? "다시 시도" : "Retry", onRetry: () => void state.refetch() }} />
        <ActionFeedback pending={change.isPending} error={change.isError && (ko ? "변경하지 못했어요. 다시 시도해 주세요." : "Couldn’t save changes. Try again.")} />
        {data && (!data.notes.length ? <Status>{ko ? "아직 저장된 기억이 없어요." : "No saved memories yet."}</Status>
          : <DetailRows>{data.notes.map(note => {
            const forget = (ko ? "잊기 " : "Forget ") + note.topic;
            return <li key={note.id} className="py-1.5">
              <Item as="div" inset={false} align="start" label={note.text}
                description={<><Text variant="caption">{kinds[note.kind]}</Text> · {[note.space,
                  note.source === "worker" ? (ko ? "작업 결과" : "Work result") : (ko ? "대화" : "Chat"),
                  new Date(note.updatedAt).toLocaleDateString(ko ? "ko" : "en")].filter(Boolean).join(" · ")}</>}
                end={confirm !== note.id && <IconButton size="sm" aria-label={forget} title={forget}
                  disabled={change.isPending} onClick={() => setConfirm(note.id)}><Trash2 /></IconButton>} />
              {confirm === note.id && <Inline wrap justify="end">
                <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => setConfirm(undefined)}>{ko ? "취소" : "Cancel"}</Button>
                <Button size="sm" variant="destructive" pending={change.isPending}
                  onClick={() => change.mutate({ type: "forget", id: note.id })}>{ko ? "삭제" : "Delete"}</Button>
              </Inline>}
            </li>;
          })}</DetailRows>)}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
