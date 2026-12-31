import { Status } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import { ViewState } from "@/design-system/patterns/ViewState";
import { useEffect, useState, type RefObject } from "react";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { preserveNewFocus } from "@/design-system/patterns/FocusReturn";
import { SettingsAction } from "./SettingsLayout";
import { ChevronDown, Info, ListTree, Send } from "lucide-react";
import type { PinkyDelivery, PinkyAction, QuestionAnswer, PinkyWork } from "@palmagent/shared";
import { usePinkyActivity } from "../hooks/remote-operations";
import { navigate } from "../router";
import { usePinkyLanguage } from "../pinky-language";
import { useUpdateState } from "../update-state";
import { PinkyDecision } from "./PinkyDecision";
import { Button, IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";
import { Textarea } from "./ui/textarea";
import { toast } from "./ui/toaster";

export function useActivityControls(room: string, enabled: boolean, running: boolean, changed?: number) {
  const ko = usePinkyLanguage() === "ko";
  const {query, action, pending} = usePinkyActivity(room, enabled, running);
  const [drafts, setDrafts] = useUpdateState<Record<string, QuestionAnswer[]>>("pinky-answers:" + room, {});
  const { refetch } = query;
  useEffect(() => { if (enabled) void refetch(); }, [changed, enabled, refetch]);
  const jobs = query.data?.jobs ?? [];
  const prompts = jobs.flatMap(job => job.prompts);
  // The transcript can unmount a question while the user reads earlier messages.
  useEffect(() => {
    if (query.data) setDrafts(previous => {
      const pending = new Set(query.data.jobs.flatMap(job => job.prompts.map(p => p.id)));
      return Object.keys(previous).every(id => pending.has(id)) ? previous
        : Object.fromEntries(Object.entries(previous).filter(([id]) => pending.has(id)));
    });
  }, [query.data]);
  function updateDraft(id: string, answers: QuestionAnswer[]) {
    setDrafts(previous => ({ ...previous, [id]: answers }));
  }
  function act(input: PinkyAction, done?: () => void) {
    void action.mutateAsync(input).then(done, () => toast({
      title: ko ? "작업 상태가 변경되었거나 요청을 전달하지 못했어요." : "Couldn’t confirm delivery. Check activity.",
      variant: "destructive",
    }));
  }
  return { jobs, drafts, updateDraft, act, query,
    pending: (id?: string) => pending.some(input => input.type === "policy" ? id === undefined : input.id === id),
    find: (id: string) => prompts.find(p => p.id === id), count: prompts.length + (query.data?.earlierDecisionRoom ? 1 : 0),
    answer: (id: string, text: string) =>
      action.mutateAsync({ type: "answer", id, answers: [{ question: "", selected: [], notes: text }] }) };
}
export type ActivityControls = ReturnType<typeof useActivityControls>;

function deliveryText({ kind, state, reason, attempts }: PinkyDelivery, ko: boolean) {
  const action = ko ? { guide: "추가 지시", answer: "답변", permission: "권한 결정", stop: "중지 요청" }
    : { guide: "Guidance", answer: "Answer", permission: "Permission decision", stop: "Stop request" };
  const label = ko ? {
    queued: "전달 대기", sending: "전달 중", accepted: "실행 호스트 접수", retry: "재시도 대기",
    confirmed: "어댑터 전달 확인", failed: "전달 실패", unconfirmed: "전달 미확인",
  } : {
    queued: "Queued", sending: "Sending", accepted: "Queued by execution host", retry: "Retry pending",
    confirmed: "Adapter confirmed delivery", failed: "Delivery failed", unconfirmed: "Unconfirmed",
  };
  const detail = ko ? {
    rejected: "실행기가 거절함", inactive: "요청이 만료됨", uncertain: "응답이 없어 자동 재전송 중단", unavailable: "실행기 연결 불가",
  } : {
    rejected: "Runner rejected the command", inactive: "Request expired", uncertain: "No receipt, automatic resend stopped", unavailable: "Runner unavailable",
  };
  return [action[kind], label[state], reason && detail[reason], attempts > 1 && (ko ? attempts + "회 시도" : attempts + " attempts")].filter(Boolean).join(" · ");
}

function Work({ job, controls }: { job: PinkyWork; controls: ActivityControls }) {
  const ko = usePinkyLanguage() === "ko";
  const [text, setText] = useUpdateState("pinky-guide:" + job.id, "");
  const [confirm, setConfirm] = useState(false);
  const { act } = controls;
  const busy = controls.pending(job.id) || job.prompts.some(prompt => controls.pending(prompt.id));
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
    {job.deliveries?.map((delivery, index) => <p key={index}
      className={delivery.state === "failed" || delivery.state === "unconfirmed" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
      {deliveryText(delivery, ko)}
    </p>)}
    {job.state === "running" && !job.prompts.length && job.summary &&
      <p className="whitespace-pre-wrap text-muted-foreground">{job.summary}</p>}
    {job.prompts.map(prompt => <div key={prompt.id} className="grid gap-2 rounded-2xl bg-muted p-3">
      {prompt.kind === "question" && prompt.questions.map((q, i) => <p key={i}>{q.question}</p>)}
      <PinkyDecision prompt={prompt} controls={controls} />
    </div>)}
    {job.state === "running" && <>
      {!job.prompts.length && <div className="flex items-center gap-1">
        <Textarea variant="reply" rows={1} placeholder={label} aria-label={label}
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

export function PinkyActivityTitle({ title, controls, trigger, closed, onDetails, onRecords }: {
  title: string; controls: ActivityControls; trigger: RefObject<HTMLButtonElement | null>; closed: boolean;
  onDetails(): void; onRecords(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const { count, jobs, query } = controls;
  const [open, setOpen] = useState(false);
  const readError = useReadError(query);
  const diagnostics = ko ? "진단" : "Diagnostics";
  const name = closed ? diagnostics : ko ? "작업 현황" : "Activity";
  const earlier = query.data?.earlierDecisionRoom;
  return <Sheet open={open} onOpenChange={value => {
    setOpen(value);
    if (value && !closed) void query.refetch();
  }}>
    <SheetTrigger asChild>
      <button ref={trigger} type="button" title={name} aria-label={title + " · " + name + (count ? " (" + count + ")" : "")}
        className="flex min-h-10 min-w-0 items-center gap-1 rounded-full after:absolute after:inset-0 after:rounded-full focus-visible:control-focus">
        <span className="truncate">{title}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        {count > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{count}</span>}
      </button>
    </SheetTrigger>
    {/* Release the focus trap before either diagnostics sheet takes over. */}
    {open && <SheetContent aria-describedby={undefined} onCloseAutoFocus={preserveNewFocus}>
      <SheetHeader><SheetTitle closeLabel={ko ? "닫기" : "Close"}>{name}</SheetTitle></SheetHeader>
      <SheetBody>
        {!closed && earlier && <Button variant="outline" className="my-2" onClick={() => navigate("/pinky/" + encodeURIComponent(earlier))}>
          {ko ? "이전 요청에 답하기" : "Answer earlier request"}
        </Button>}
        {!closed && <ViewState compact hasRows={!!jobs.length || !!earlier} loaded={!!query.data} pending={query.isFetching}
          label={ko ? "작업 불러오는 중" : "Loading work"} error={readError && (ko ? "작업을 불러올 수 없어요." : "Couldn’t load work.")}
          retry={{ label: ko ? "다시 시도" : "Try again", busy: query.isFetching, onRetry: () => void query.refetch() }}
          empty={<Status>{ko ? "아직 작업이 없어요." : "No work yet."}</Status>} />}
        {!closed && !!jobs.length && <div className="divide-y">{jobs.map(job => <Work key={job.id} job={job} controls={controls} />)}</div>}
        <Disclosure defaultOpen={closed} className={closed ? undefined : "mt-2 border-t pt-2"}>
          {!closed && <DisclosureTrigger>{diagnostics}</DisclosureTrigger>}
          <DisclosureContent>
            <SheetClose asChild><SettingsAction icon={Info} onClick={onDetails}>{ko ? "세션 정보" : "Session details"}</SettingsAction></SheetClose>
            <SheetClose asChild><SettingsAction icon={ListTree} onClick={onRecords}>{ko ? "실행 기록" : "Execution records"}</SettingsAction></SheetClose>
          </DisclosureContent>
        </Disclosure>
      </SheetBody>
    </SheetContent>}
  </Sheet>;
}
