import { useEffect, useRef, useState, type RefObject } from "react";
import { Reply } from "lucide-react";
import type { PinkyReplyTarget } from "@palmagent/shared";
import { usePinkyMessageSearch } from "../hooks/remote-operations";
import { usePinkyLanguage } from "../pinky-language";
import { navigate } from "../router";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

export function PinkyMessageSearch({ room, trigger, onClose, onReply }: {
  room: string; trigger: RefObject<HTMLButtonElement | null>; onClose(): void; onReply?: (target: PinkyReplyTarget) => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const title = ko ? "메시지 검색" : "Search messages";
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const selected = useRef<PinkyReplyTarget | null>(null);
  useEffect(() => {
    if (composing) return;
    const timer = setTimeout(() => setQuery(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input, composing]);
  const results = usePinkyMessageSearch(query);
  return <Sheet open onOpenChange={open => { if (!open) onClose(); }}>
    <SheetContent autoFocus aria-describedby={undefined} returnFocus={trigger} onCloseAutoFocus={event => {
      if (selected.current) { event.preventDefault(); onReply?.(selected.current); }
    }}>
      <SheetHeader><SheetTitle>{title}</SheetTitle>
        <Input type="search" maxLength={160} value={input} placeholder={title} aria-label={title}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
          onChange={event => setInput(event.target.value)} />
      </SheetHeader>
      <SheetBody>
        {input.trim() && (input.trim() !== query || results.isPending
          ? <p role="status" className="py-3 text-sm text-muted-foreground">{ko ? "검색 중…" : "Searching…"}</p>
          : results.isError ? <Button variant="outline" onClick={() => void results.refetch()}>{ko ? "검색 다시 시도" : "Retry search"}</Button>
          : !results.data.length ? <p role="status" className="py-3 text-sm text-muted-foreground">{ko ? "일치하는 메시지가 없어요." : "No matching messages."}</p>
          : <ul className="divide-y">{results.data.map(({ room: source, key, text, role, ts, quote }) =>
            <li key={source + ":" + key} className="space-y-1 py-3">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{role === "assistant" ? "Pinky" : ko ? "나" : "You"} · {new Date(ts).toLocaleString(ko ? "ko" : "en", { dateStyle: "medium", timeStyle: "short" })}</span>
                {source === room ? onReply && <Button variant="ghost" size="sm" onClick={() => {
                  selected.current = { key, text, role }; onClose();
                }}><Reply />{ko ? "답장" : "Reply"}</Button>
                  : <Button variant="ghost" size="sm" onClick={() => { onClose(); navigate("/pinky/" + encodeURIComponent(source)); }}>
                    {ko ? "원문 열기" : "Open original"}</Button>}
              </div>
              {quote && <p className="truncate border-l-2 pl-2 text-xs text-muted-foreground">{quote}</p>}
              <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{text}</p>
            </li>)}</ul>)}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
