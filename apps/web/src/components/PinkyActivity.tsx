import { ConfirmDialog } from "@/design-system/patterns/ConfirmDialog";
import { DetailSection, DetailRows } from "@/design-system/patterns/Detail";
import { Icon, Inline, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { Item } from "@/design-system/primitives/Item";
import { Status } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import { ViewState } from "@/design-system/patterns/ViewState";
import { useEffect, useState, type RefObject } from "react";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { preserveNewFocus } from "@/design-system/patterns/FocusReturn";
import { SettingsAction } from "./SettingsLayout";
import { ArrowUp, ChevronDown, CircleAlert, CircleCheck, CircleHelp, Clock, Info, ListTree, MessageCircleQuestion, Square } from "lucide-react";
import type { PinkyDelivery, PinkyAction, QuestionAnswer, PinkyWork } from "@palmagent/shared";
import { usePinkyActivity } from "../hooks/remote-operations";
import { navigate } from "../router";
import { usePinkyLanguage } from "../pinky-language";
import { useUpdateState } from "../update-state";
import { PinkyDecision } from "./PinkyDecision";
import { Button, IconButton } from "./ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./ui/input-group";
import { Spinner } from "./ui/spinner";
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
  return { room, jobs, drafts, updateDraft, act, query,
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

function Deliveries({ job }: { job: PinkyWork }) {
  const ko = usePinkyLanguage() === "ko";
  if (!job.deliveries?.length) return null;
  return <Stack gap="tight">
    {job.deliveries.map((delivery, index) => <Text key={index} variant="note"
      tone={delivery.state === "failed" || delivery.state === "unconfirmed" ? "danger" : "muted"}>
      {deliveryText(delivery, ko)}
    </Text>)}
  </Stack>;
}

function CurrentWork({ job, controls, text, setText }: {
  job: PinkyWork; controls: ActivityControls; text: string; setText(value: string): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const busy = controls.pending(job.id) || job.prompts.some(prompt => controls.pending(prompt.id));
  const running = job.state === "running";
  const waiting = job.prompts.length > 0;
  const status = waiting ? (ko ? "응답 대기 중" : "Needs your input")
    : running ? (ko ? "진행 중" : "Working")
    : job.state === "report" ? (ko ? "결과 정리 중" : "Preparing update")
    : ko ? "대기 중" : "Queued";
  const label = ko ? "추가 지시" : "Guide work";
  const stop = ko ? "작업 중지" : "Stop work";
  return <Surface asChild padding="row">
    <section className="flex flex-col gap-2 wrap-anywhere">
      <Inline justify="between" wrap gap="related">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
          {waiting ? <Icon icon={MessageCircleQuestion} size="inline" /> :
            running || job.state === "report" ? <Spinner /> : <Icon icon={Clock} size="inline" />}
          {status}
        </span>
        {running && <ConfirmDialog destructive disabled={busy}
          trigger={<Button type="button" size="xs" variant="ghost" shape="pill" aria-label={stop}
            className="-my-2 -mr-1" disabled={busy}>
            <Square data-icon="inline-start" fill="currentColor" />{ko ? "중지" : "Stop"}
          </Button>}
          title={ko ? "이 작업을 중지할까요?" : "Stop this work?"}
          description={<span className="line-clamp-3">{job.request}</span>}
          cancel={ko ? "취소" : "Cancel"} confirm={ko ? "중지 확인" : "Confirm stop"}
          onConfirm={() => controls.act({ type: "stop", id: job.id })} />}
      </Inline>
      <Text asChild variant="list" weight="medium"><h3>{job.request}</h3></Text>
      <Deliveries job={job} />
      {running && !waiting && job.summary &&
        <p className="whitespace-pre-wrap text-muted-foreground">{job.summary}</p>}
      {job.prompts.map(prompt => <div key={prompt.id} className="min-w-0">
        <PinkyDecision prompt={prompt} controls={controls} showQuestions />
      </div>)}
      {running && !waiting && <InputGroup className="mt-1 flex-nowrap items-end rounded-(--pds-radius-surface) p-1">
        <InputGroupTextarea rows={1} placeholder={label} aria-label={label}
          className="field-sizing-content max-h-32 min-h-9 self-center px-2 py-1.5"
          disabled={busy} value={text} onChange={event => setText(event.target.value)} />
        <InputGroupAddon align="inline-end">
          <IconButton aria-label={ko ? "지시 보내기" : "Send guidance"} variant={text.trim() ? "default" : "ghost"}
            disabled={busy || !text.trim()} onClick={() => controls.act({
              type: "guide", id: job.id, messageId: crypto.randomUUID(), text,
            }, () => setText(""))}><ArrowUp /></IconButton>
        </InputGroupAddon>
      </InputGroup>}
    </section>
  </Surface>;
}

function WorkResult({ job }: { job: PinkyWork }) {
  const ko = usePinkyLanguage() === "ko";
  const [expanded, setExpanded] = useState(false);
  const completed = job.outcome === "completed";
  const failed = job.outcome === "failed";
  const status = completed ? (ko ? "완료" : "Completed") : failed ? (ko ? "실패" : "Failed")
    : job.outcome === "incomplete" ? (ko ? "미완료" : "Incomplete") : (ko ? "결과 미확인" : "Unconfirmed");
  const tone = completed ? "success" : failed ? "danger" : "warning";
  const content = <Item inset={false} labelLines={job.summary && !expanded ? 2 : undefined}
    start={<Icon icon={completed ? CircleCheck : failed ? CircleAlert : CircleHelp} tone={tone} />}
    label={<>
      {completed && <span className="sr-only">{status} </span>}
      {job.request}
    </>}
    status={!completed && <Text variant="caption" tone={tone}>{status}</Text>} />;
  return <li>
    {job.summary ? <Disclosure open={expanded} onOpenChange={setExpanded}>
      <DisclosureTrigger row>
        {content}<span className="sr-only">{ko ? "결과 보기" : "View result"}</span>
      </DisclosureTrigger>
      <DisclosureContent className="pb-3">
        <Surface padding="row" className="leading-relaxed whitespace-pre-wrap">{job.summary}</Surface>
      </DisclosureContent>
    </Disclosure> : <div className="flex py-1.5">{content}</div>}
    {!!job.deliveries?.length && <div className="pb-3"><Deliveries job={job} /></div>}
  </li>;
}

export function PinkyActivityTitle({ title, controls, trigger, closed, onDetails, onRecords }: {
  title: string; controls: ActivityControls; trigger: RefObject<HTMLButtonElement | null>; closed: boolean;
  onDetails(): void; onRecords(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const { count, jobs, query } = controls;
  const current = jobs.filter(job => job.state !== "done");
  const history = jobs.filter(job => job.state === "done");
  // The sheet unmounts on dismissal. Keep unsent guidance with its job while
  // it is running, including while a question temporarily replaces the field.
  const [guides, setGuides] = useUpdateState<Record<string, string>>("pinky-guides:" + controls.room, {});
  useEffect(() => {
    if (!query.data) return;
    const running = new Set(query.data.jobs.filter(job => job.state === "running").map(job => job.id));
    setGuides(previous => Object.keys(previous).every(id => running.has(id)) ? previous
      : Object.fromEntries(Object.entries(previous).filter(([id]) => running.has(id))));
  }, [query.data]);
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
      <SheetBody className="flex flex-col gap-4">
        {!closed && earlier && <Button variant="outline" onClick={() => navigate("/pinky/" + encodeURIComponent(earlier))}>
          {ko ? "이전 요청에 답하기" : "Answer earlier request"}
        </Button>}
        {!closed && <ViewState compact hasRows={!!jobs.length || !!earlier} loaded={!!query.data} pending={query.isFetching}
          label={ko ? "작업 불러오는 중" : "Loading work"} error={readError && (ko ? "작업을 불러올 수 없어요." : "Couldn’t load work.")}
          retry={{ label: ko ? "다시 시도" : "Try again", busy: query.isFetching, onRetry: () => void query.refetch() }}
          empty={<Status>{ko ? "아직 작업이 없어요." : "No work yet."}</Status>} />}
        {!closed && current.map(job => <CurrentWork key={job.id} job={job} controls={controls}
          text={guides[job.id] ?? ""} setText={text => setGuides(previous => ({ ...previous, [job.id]: text }))} />)}
        {!closed && !!history.length && <DetailSection title={ko ? "최근 작업" : "Recent work"}>
          <DetailRows>{history.map(job => <WorkResult key={job.id} job={job} />)}</DetailRows>
        </DetailSection>}
        <Disclosure defaultOpen={closed}>
          {!closed && <DisclosureTrigger row>{diagnostics}</DisclosureTrigger>}
          <DisclosureContent>
            <SheetClose asChild><SettingsAction icon={Info} onClick={onDetails}>{ko ? "세션 정보" : "Session details"}</SettingsAction></SheetClose>
            <SheetClose asChild><SettingsAction icon={ListTree} onClick={onRecords}>{ko ? "실행 기록" : "Execution records"}</SettingsAction></SheetClose>
          </DisclosureContent>
        </Disclosure>
      </SheetBody>
    </SheetContent>}
  </Sheet>;
}
