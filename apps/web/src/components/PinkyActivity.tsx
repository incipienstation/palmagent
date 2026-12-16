import { useEffect, useState } from "react";
import { ChevronDown, Send } from "lucide-react";
import type { PinkyAction, PinkyPrompt, PinkyReplyTarget, PinkyWork } from "@palmagent/shared";
import { usePinkyActivity } from "../hooks/remote-operations";
import { usePinkyLanguage } from "../pinky-language";
import { useUpdateState } from "../update-state";
import { ApprovalCard } from "./ApprovalCard";
import { QuestionCard } from "./QuestionCard";
import { Button, IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";
import { Switch } from "./ui/switch";
import { Textarea } from "./ui/textarea";
import { toast } from "./ui/toaster";

export function useActivityControls(room: string, enabled: boolean, changed?: number) {
  const ko = usePinkyLanguage() === "ko";
  const {query, action} = usePinkyActivity(room, enabled);
  const [selection, setSelection] = useState<string | null>(null);
  const { refetch } = query;
  useEffect(() => { if (enabled) void refetch(); }, [changed, enabled, refetch]);
  const jobs = query.data?.jobs ?? [];
  const prompts = jobs.flatMap(job => job.prompts);
  function open(id = "") { setSelection(id); void refetch(); }
  function act(input: PinkyAction, done?: () => void) {
    action.mutate(input, {
      onSuccess: () => {
        done?.();
        if ("id" in input && input.id === selection) setSelection(null);
      },
      onError: () => toast({ title: ko ? "작업 상태가 변경되었거나 요청을 전달하지 못했어요." : "Couldn’t confirm delivery. Check activity.", variant: "destructive" }),
    });
  }
  return { jobs, selection, open, close: () => setSelection(null), act, query, busy: action.isPending,
    find: (id: string) => prompts.find(p => p.id === id), count: prompts.length,
    answer: (id: string, text: string) =>
      action.mutateAsync({ type: "answer", id, answers: [{ question: "", selected: [], notes: text }] }) };
}
export type ActivityControls = ReturnType<typeof useActivityControls>;

export function PinkyDecisionButton({ controls, id, target, reply }: {
  controls: ActivityControls; id: string; target?: PinkyReplyTarget; reply?: (target: PinkyReplyTarget) => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const prompt = controls.find(id);
  if (!prompt) return null;
  return <div className="mt-2 flex flex-wrap gap-2">
    <Button variant="outline" size="sm" onClick={() => controls.open(id)}>
      {prompt.kind === "question" ? (ko ? "답변하기" : "Answer") : (ko ? "요청 검토" : "Review request")}
    </Button>
    {target && reply && prompt.kind === "question" && prompt.questions.length === 1 &&
      <Button variant="ghost" size="sm" onClick={() => reply(target)}>{ko ? "직접 답장" : "Write a reply"}</Button>}
  </div>;
}

function Decision({ controls, prompt }: { controls: ActivityControls; prompt: PinkyPrompt }) {
  const ko = usePinkyLanguage() === "ko";
  const { busy, act } = controls;
  const id = prompt.id;
  const decide = (allow: boolean) => act({ type: "permission", id, allow });
  if (prompt.kind === "question") return <QuestionCard checkpointKey={id} questions={prompt.questions} busy={busy}
    onSubmit={answers => act({type: "answer", id, answers})} />;
  if (prompt.kind === "permission") return <ApprovalCard busy={busy}
    request={{ requestId: id, tool: prompt.tool, input: prompt.details && JSON.parse(prompt.details), reason: prompt.reason }}
    onDecision={decision => decide(decision === "approve")} />;
  return <>
    <p className="whitespace-pre-wrap">{prompt.assignment}</p>
    <p className="text-xs text-muted-foreground">{[prompt.agent, prompt.permission].filter(Boolean).join(" · ")}</p>
    <div className="flex justify-end gap-2">
      <Button variant="outline" disabled={busy} onClick={() => decide(false)}>{ko ? "거절" : "Decline"}</Button>
      <Button disabled={busy} onClick={() => decide(true)}>{ko ? "작업 시작" : "Start work"}</Button>
    </div>
  </>;
}

function Work({ job, controls }: { job: PinkyWork; controls: ActivityControls }) {
  const ko = usePinkyLanguage() === "ko";
  const [text, setText] = useUpdateState("pinky-guide:" + job.id, "");
  const [confirm, setConfirm] = useState(false);
  const { selection, busy, act } = controls;
  const status = job.prompts.length ? (ko ? "응답 대기 중" : "Needs your input")
    : job.state === "running" ? (ko ? "진행 중" : "Working")
    : job.state === "report" ? (ko ? "결과 정리 중" : "Preparing update")
    : job.state !== "done" ? (ko ? "대기 중" : "Queued")
    : job.outcome === "completed" ? (ko ? "완료" : "Completed")
    : job.outcome === "failed" ? (ko ? "실패" : "Failed") : (ko ? "결과 미확인" : "Unconfirmed");
  const label = ko ? "추가 지시" : "Guide work";
  return <section className="grid min-w-0 gap-2 py-4 text-sm wrap-anywhere">
    <div className={job.prompts.length ? "font-medium text-primary" : "text-xs text-muted-foreground"}>{status}</div>
    <h3 className="font-medium">{job.request}</h3>
    {job.state === "running" && !job.prompts.length && job.summary &&
      <p className="whitespace-pre-wrap text-muted-foreground">{job.summary}</p>}
    {job.prompts.filter(p => !selection || p.id === selection).map(prompt =>
      <Decision key={prompt.id} prompt={prompt} controls={controls} />)}
    {job.state === "running" && <>
      {!job.prompts.length && <div className="flex items-center gap-1">
        <Textarea rows={1} className="max-h-28 min-h-9" placeholder={label} aria-label={label}
          disabled={busy} value={text} onChange={e => setText(e.target.value)} />
        <IconButton aria-label={ko ? "지시 보내기" : "Send guidance"} disabled={busy || !text.trim()}
          onClick={() => act({ type: "guide", id: job.id, messageId: crypto.randomUUID(), text }, () => setText(""))}><Send /></IconButton>
      </div>}
      <div className="flex justify-end gap-2">
        {confirm && <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>{ko ? "취소" : "Cancel"}</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => confirm ? act({ type: "stop", id: job.id }) : setConfirm(true)}>
          {confirm ? (ko ? "중지 확인" : "Confirm stop") : (ko ? "작업 중지" : "Stop work")}
        </Button>
      </div>
    </>}
    {job.state === "done" && job.summary && <details>
      <summary className="cursor-pointer text-muted-foreground">{ko ? "결과 보기" : "View result"}</summary>
      <p className="mt-2 whitespace-pre-wrap">{job.summary}</p>
    </details>}
  </section>;
}

export function PinkyActivityTitle({ title, controls }: { title: string; controls: ActivityControls }) {
  const ko = usePinkyLanguage() === "ko";
  const { count, selection, jobs, query, busy, act } = controls;
  const name = ko ? "작업 현황" : "Activity";
  const visible = selection ? jobs.filter(job => job.prompts.some(p => p.id === selection)) : jobs;
  return <Sheet open={selection !== null} onOpenChange={open => open ? controls.open() : controls.close()}>
    <SheetTrigger asChild>
      <button type="button" title={name} aria-label={title + " · " + name + (count ? " (" + count + ")" : "")}
        className="flex min-h-10 min-w-0 items-center gap-1 rounded-full focus-visible:control-focus">
        <span className="truncate">{title}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        {count > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{count}</span>}
      </button>
    </SheetTrigger>
    <SheetContent aria-describedby={undefined}>
      <SheetHeader><SheetTitle>{name}</SheetTitle></SheetHeader>
      <SheetBody>
        {!selection && query.data && <label className="flex items-center justify-between gap-3 border-b pb-3 text-sm">
          {ko ? "이 대화에서 새 작업 시작 전 승인받기" : "Ask before starting new work in this chat"}
          <Switch checked={query.data.review} disabled={busy} onCheckedChange={review => act({type: "policy", review})} />
        </label>}
        {query.isError ? <Button variant="outline" onClick={() => void query.refetch()}>{ko ? "다시 시도" : "Try again"}</Button>
          : query.isPending ? <p role="status">…</p>
          : !visible.length ? <p className="py-4 text-sm text-muted-foreground">{selection ? (ko ? "이미 처리된 요청이에요." : "This request has closed.") : (ko ? "아직 작업이 없어요." : "No work yet.")}</p>
          : <div className="divide-y">{visible.map(job => <Work key={job.id} job={job} controls={controls} />)}</div>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
