import { ActionFeedback } from "@/design-system/patterns/Feedback";
import { ViewState } from "@/design-system/patterns/ViewState";
import { useReadError } from "@/hooks/useReadError";
import { useState, type RefObject } from "react";
import { usePinkyMemory } from "../hooks/remote-operations";
import { usePinkyLanguage } from "../pinky-language";
import { Button } from "./ui/button";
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
      <SheetHeader><SheetTitle>{ko ? "기억" : "Memory"}</SheetTitle></SheetHeader>
      <SheetBody>
        <ViewState compact pending={state.isFetching} loaded={!!data} hasRows={!!data} label={ko ? "기억 불러오는 중" : "Loading memory"}
          error={readError && (ko ? "기억을 불러올 수 없어요." : "Couldn’t load memory.")}
          retry={{ busy: state.isFetching, label: ko ? "다시 시도" : "Retry", onRetry: () => void state.refetch() }} />
        {data && <div className="divide-y text-sm">
            {!data.enabled && <p className="py-3 text-muted-foreground">{ko
              ? "장기 기억이 꺼져 있어요. Pinky 설정의 고급 설정에서 다시 켤 수 있어요."
              : "Memory is paused. Resume it in Pinky settings under Advanced."}</p>}
            <ActionFeedback pending={change.isPending} error={change.isError && (ko ? "변경하지 못했어요. 다시 시도해 주세요." : "Couldn’t save changes. Try again.")} />
            {!data.notes.length ? <p className="py-4 text-muted-foreground">{ko ? "아직 저장된 기억이 없어요." : "No saved memories yet."}</p>
              : <ul className="divide-y">{data.notes.map(note =>
                <li key={note.id} className="py-3 [overflow-wrap:anywhere]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{[note.space, kinds[note.kind],
                      note.source === "worker" ? (ko ? "작업 결과" : "Work result") : (ko ? "대화" : "Chat"),
                      new Date(note.updatedAt).toLocaleDateString(ko ? "ko" : "en")].filter(Boolean).join(" · ")}</span>
                    {confirm === note.id ? <div className="flex shrink-0">
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(undefined)}>{ko ? "취소" : "Cancel"}</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" pending={change.isPending}
                        onClick={() => change.mutate({ type: "forget", id: note.id })}>{ko ? "삭제" : "Delete"}</Button>
                    </div> : <Button size="sm" variant="ghost" aria-label={(ko ? "잊기 " : "Forget ") + note.topic}
                      onClick={() => setConfirm(note.id)}>{ko ? "잊기" : "Forget"}</Button>}
                  </div>
                  <p>{note.text}</p>
                </li>)}</ul>}
          </div>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
