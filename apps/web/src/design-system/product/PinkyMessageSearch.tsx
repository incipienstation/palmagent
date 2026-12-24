import { useEffect, useRef, useState, type RefObject } from "react";
import { Reply } from "lucide-react";
import type { PinkyReplyTarget, PinkyMessageMatch } from "@palmagent/shared";
import { usePinkyLanguage } from "@/pinky-language";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Status } from "../patterns/Feedback";
import { ViewState } from "../patterns/ViewState";

export function PinkyMessageSearch({ room, trigger, onClose, onReply, onOpenRoom, query, onSearch, matches, failed, retry }: {
  room: string; trigger: RefObject<HTMLButtonElement | null>; onClose(): void;
  onReply?(target: PinkyReplyTarget): void; onOpenRoom?(room: string): void;
  query: string; onSearch(text: string): void; matches?: PinkyMessageMatch[]; failed: boolean; retry(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const title = ko ? "메시지 검색" : "Search messages";
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [composing, setComposing] = useState(false);
  const selected = useRef<PinkyReplyTarget | null>(null);
  useEffect(() => {
    if (composing) return;
    const timer = setTimeout(() => onSearch(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input, composing, onSearch]);
  const current = input.trim() === query;
  const rows = current && query ? matches : undefined;
  const error = current && failed ? (ko ? "메시지를 검색할 수 없어요." : "Couldn’t search messages.") : undefined;
  return <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent size="panel" autoFocus aria-describedby={undefined} returnFocus={trigger} onCloseAutoFocus={event => {
      if (selected.current) { event.preventDefault(); onReply?.(selected.current); }
    }}>
      <SheetHeader>
        <SheetTitle closeLabel={ko ? "닫기" : "Close"}>{title}</SheetTitle>
        <SearchField inputRef={inputRef} label={title} clearLabel={ko ? "검색어 지우기" : "Clear search"}
          maxLength={160} value={input} onChange={setInput}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
      </SheetHeader>
      <SheetBody>
        {!!input.trim() && <ViewState compact loaded={!!rows} pending={!rows && !error} hasRows={!!rows?.length}
          label={ko ? "검색 중…" : "Searching…"} error={error}
          retry={{ busy: false, label: ko ? "다시 시도" : "Retry", onRetry: retry }}
          empty={<Status className="px-3 py-3">{ko ? "일치하는 메시지가 없어요." : "No matching messages."}</Status>} />}
        {!!rows?.length && <ul className="divide-y">{rows.map(({ room: source, key, text, role, ts, quote }) =>
          <li key={source + ":" + key} className="space-y-1 py-3">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{role === "assistant" ? "Pinky" : ko ? "나" : "You"} · {new Date(ts).toLocaleString(ko ? "ko" : "en", { dateStyle: "medium", timeStyle: "short" })}</span>
              {source === room ? onReply && <Button variant="ghost" size="sm" onClick={() => {
                selected.current = { key, text, role }; onClose();
              }}><Reply />{ko ? "답장" : "Reply"}</Button>
                : onOpenRoom && <Button variant="ghost" size="sm" onClick={() => { onClose(); onOpenRoom(source); }}>
                  {ko ? "원문 열기" : "Open original"}</Button>}
            </div>
            {quote && <p className="truncate border-l-2 pl-2 text-xs text-muted-foreground">{quote}</p>}
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{text}</p>
          </li>)}</ul>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
