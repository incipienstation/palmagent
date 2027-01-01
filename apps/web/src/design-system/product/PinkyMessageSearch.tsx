import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUpRight, Reply } from "lucide-react";
import type { PinkyReplyTarget, PinkyMessageMatch } from "@palmagent/shared";
import { usePinkyLanguage } from "@/pinky-language";
import { IconButton } from "@/shared/ui/button";
import { DetailRows } from "@/shared/ui/patterns/Detail";
import { Item } from "@/shared/ui/primitives/Item";
import { Text } from "@/shared/ui/primitives/layout";
import { SearchField } from "@/shared/ui/search-field";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { Status } from "@/shared/ui/patterns/Feedback";
import { ViewState } from "@/shared/ui/patterns/ViewState";

export function PinkyMessageSearch({ room, trigger, onClose, onReply, onOpenRoom, query, onSearch, matches, failed, retry }: {
  room: string; trigger: RefObject<HTMLButtonElement | null>; onClose(): void;
  onReply?(target: PinkyReplyTarget): void; onOpenRoom?(room: string): void;
  query: string; onSearch(text: string): void; matches?: PinkyMessageMatch[]; failed: boolean; retry(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const title = ko ? "메시지 검색" : "Search messages";
  const reply = ko ? "답장" : "Reply";
  const original = ko ? "원문 열기" : "Open original";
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
        {!!rows?.length && <DetailRows>{rows.map(({ room: source, key, text, role, ts, quote }) =>
          <li key={source + ":" + key} className="py-1.5">
            <Item as="div" inset={false} align="start" label={<>
              {quote && <Text variant="note" tone="muted" lines={1} className="mb-1 border-l-2 pl-2">{quote}</Text>}
              <p className="whitespace-pre-wrap">{text}</p>
            </>} description={<><Text variant="caption">{role === "assistant" ? "Pinky" : ko ? "나" : "You"}</Text> · <time
              dateTime={new Date(ts).toISOString()}>{new Date(ts).toLocaleString(ko ? "ko" : "en", { dateStyle: "medium", timeStyle: "short" })}</time></>}
              end={source === room ? onReply && <IconButton size="sm" aria-label={reply} title={reply} onClick={() => {
                selected.current = { key, text, role }; onClose();
              }}><Reply /></IconButton>
                : onOpenRoom && <IconButton size="sm" aria-label={original} title={original} onClick={() => { onClose(); onOpenRoom(source); }}>
                  <ArrowUpRight /></IconButton>} />
          </li>)}</DetailRows>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
