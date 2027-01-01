import { useState } from "react";
import { MessageSquare, Search, UserRound } from "lucide-react";
import { Button, IconButton } from "@/shared/ui/button";
import { SearchPicker } from "@/shared/ui/patterns/Picker";
import { OptionItem } from "@/shared/ui/patterns/OptionList";

export type MessageLink = { key: string; author: "user" | "assistant"; text: string };

type Props = {
  ko?: boolean;
  messages: () => MessageLink[];
  onJump(key: string): void;
  earlier?: { busy: boolean; paused: boolean; error?: string; load(): void };
};

const pageSize = 40;

// Keep the introduction (or the matching passage) in the picker. Rendering a
// second Markdown tree here would also mount every attachment and code block.
function excerpt(text: string, needle: string, self: boolean) {
  const start = needle ? Math.max(0, text.toLowerCase().indexOf(needle) - 14) : 0;
  const sample = text.slice(start, start + 180).trim();
  const summary = self ? sample : (needle ? sample : sample.split(/\n\s*\n/, 1)[0])
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\s*\|?\s*:?-{3,}[-:| \t]*$/gm, "")
    .replace(/\*\*|`/g, "");
  return (start ? "…" : "") + (summary || sample).replace(/\s+/g, " ");
}

// Read the transcript only while browsing. A long running task can change
// several times per second, even when nobody is using the index.
export function MessageIndex({ ko, messages, onJump, earlier }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const title = ko ? "메시지로 이동" : "Jump to message";
  const search = ko ? "대화에서 찾기" : "Find in conversation";
  const needle = query.trim().toLowerCase();
  const matches = open ? messages().filter(m => !needle || m.text.toLowerCase().includes(needle)).reverse() : [];
  const more = matches.length > limit;
  const loading = ko ? "이전 메시지 불러오는 중…" : "Loading earlier messages…";
  function filter(value: string) {
    setQuery(value);
    setLimit(pageSize);
  }
  function moreResults() {
    if (more) return <Button className="my-2 w-full" variant="ghost" onClick={() => setLimit(value => value + pageSize)}>
      {ko ? "더 보기" : "Show more"}
    </Button>;
    if (!earlier || (earlier.error && !matches.length)) return;
    let label = ko ? "이전 메시지 더 보기" : "Load earlier messages";
    if (earlier.paused) label = ko ? "연결 대기 중…" : "Waiting for connection…";
    else if (earlier.busy) label = loading;
    else if (earlier.error) label = ko ? "다시 시도" : "Retry loading earlier messages";
    return <Button className="my-2 w-full" variant="ghost" disabled={earlier.busy || earlier.paused}
      onClick={earlier.load}>{label}</Button>;
  }
  return <SearchPicker title={title} open={open}
    onOpenChange={next => { setOpen(next); if (!next) filter(""); }}
    trigger={<IconButton aria-label={title} title={title}><Search /></IconButton>}
    closeLabel={ko ? "닫기" : "Close"} listLabel={ko ? "메시지" : "Messages"}
    search={{ label: search, placeholder: search, value: query, onChange: filter, clearLabel: ko ? "검색어 지우기" : "Clear search" }}
    results={{ loaded: true, pending: !!earlier?.busy, label: loading, hasRows: !!matches.length,
      error: matches.length ? undefined : earlier?.error, retry: earlier && { busy: earlier.busy, onRetry: earlier.load, label: ko ? "다시 시도" : "Retry" },
      emptyLabel: ko ? "불러온 메시지 중 일치하는 내용이 없어요." : "No matches in loaded messages." }}
    selection={{ onChange: onJump }}
    after={moreResults()}>
    {matches.slice(0, limit).map(({ key, author, text }) => {
      const self = author === "user";
      const name = self ? (ko ? "나" : "You") : (ko ? "답변" : "Assistant");
      const Icon = self ? UserRound : MessageSquare;
      return <OptionItem key={key} value={key} align="start" start={<Icon className="text-muted-foreground" />}
        labelLines={2} label={<><span className="sr-only">{name} </span>{excerpt(text, needle, self)}</>} />;
    })}
  </SearchPicker>;
}
