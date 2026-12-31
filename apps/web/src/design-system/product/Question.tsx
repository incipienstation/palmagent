import { usePinkyLanguage } from "@/pinky-language";
import { cn } from "@/lib/utils";
import { Questionnaire } from "@shadcn/react/questionnaire";
import { useMemo, type ReactNode } from "react";
import { Check, Ellipsis, Reply, Square } from "lucide-react";
import type { AskQuestion, AskQuestionOption, QuestionAnswer } from "@palmagent/shared";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button, IconButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import type { TaskActionKind } from "@/task-activity";
import { useUpdateState } from "@/update-state";

// Quick replies submit on activation. Staged choices retain native radio and
// checkbox semantics until the user submits the questionnaire.
const optionStyle = "relative flex min-h-(--pds-touch) w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 text-left text-sm enabled:hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring focus-visible:control-focus disabled:cursor-default disabled:text-muted-foreground data-disabled:opacity-50 data-checked:border-primary data-checked:bg-accent aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-primary";

function OptionText({ option }: { option: AskQuestionOption }) {
  return <>
    <span className="block font-medium">{option.label}</span>
    {option.description && <span className="mt-0.5 block text-muted-foreground">{option.description}</span>}
  </>;
}

export function InlineOptions({ options, selected, choose, busy }: {
  options: AskQuestionOption[]; selected: string[]; choose?: (label: string) => void; busy?: boolean;
}) {
  const settled = !choose && selected.length > 0;
  return <div className="grid min-w-0 gap-1.5">
    {options.map((option, i) => {
      const checked = selected.includes(option.label);
      if (settled && !checked) return null;
      return <button key={i} type="button" aria-pressed={checked} disabled={busy || !choose}
        onClick={() => choose?.(option.label)} className={settled
          ? "flex min-w-0 items-center gap-2 text-left text-sm text-muted-foreground"
          : cn(optionStyle, "items-center border-transparent bg-background py-2")}>
        <span className="min-w-0 flex-1 wrap-anywhere"><OptionText option={option} /></span>
        {checked && <Check className="size-4 shrink-0" aria-hidden />}
      </button>;
    })}
  </div>;
}

function AnswerField({ value, onChange, disabled }: {
  value: string; onChange(value: string): void; disabled: boolean;
}) {
  const ko = usePinkyLanguage() === "ko";
  return <Textarea rows={1} aria-label={ko ? "직접 작성한 답변 또는 추가 설명" : "Written answer or additional context"}
    placeholder={ko ? "답변 또는 추가 설명…" : "Answer or add context…"}
    className="field-sizing-content max-h-28 min-h-(--pds-touch) resize-none rounded-xl bg-background"
    disabled={disabled} value={value} onChange={event => onChange(event.target.value)} />;
}

// Only the prompt owns this state. The rest of the room stays interactive.
export function InlineResponse({ answered, children }: { answered?: boolean; children: ReactNode }) {
  const ko = usePinkyLanguage() === "ko";
  const label = answered ? (ko ? "답변 완료" : "Answered") : (ko ? "질문" : "Question");
  return <div data-inline-response="" className="mt-1 grid min-w-0 gap-1.5">
    <span className={answered ? "text-xs font-medium text-muted-foreground" : "sr-only"}>{label}</span>
    {children}
  </div>;
}

// A worker can ask while other requests are open. Keep each answer in the
// caller's request-specific draft, independent of the chat composer.
export function InlineQuestion({ questions, showQuestions, draft, change, busy, send, reply }: {
  questions: AskQuestion[]; showQuestions?: boolean; draft?: QuestionAnswer[]; change(answers: QuestionAnswer[]): void;
  busy: boolean; send(answers: QuestionAnswer[]): void; reply?(): void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const single = questions.length === 1;
  const quick = single && !questions[0].multiSelect && (questions[0].options.length > 0 || !!reply);
  const answers: QuestionAnswer[] = draft ?? questions.map(q => ({ question: q.question, selected: [] }));
  function edit(index: number, patch: Partial<QuestionAnswer>) {
    change(answers.map((a, i) => i === index ? { ...a, ...patch } : a));
  }
  return <InlineResponse><div className="grid min-w-0 gap-1.5" aria-busy={busy}>
    {questions.map((q, i) => {
      const { selected, notes } = answers[i];
      return <div key={i} role="group" aria-label={q.question} className="grid min-w-0 gap-1.5">
        {!single && <span className="text-sm font-medium wrap-anywhere">{q.header || (ko ? `질문 ${i + 1}` : `Question ${i + 1}`)}</span>}
        {showQuestions && <span className="font-medium wrap-anywhere">{q.question}</span>}
        {q.multiSelect && <span className="text-xs text-muted-foreground">{ko ? "여러 개 선택 가능" : "Select all that apply"}</span>}
        {!!q.options.length && <InlineOptions options={q.options} selected={selected} busy={busy} choose={label => {
          if (quick) return send([{question: q.question, selected: [label]}]);
          edit(i, { selected: selected.includes(label) ? selected.filter(value => value !== label)
            : q.multiSelect ? [...selected, label] : [label] });
        }} />}
        {!quick && <AnswerField disabled={busy} value={notes ?? ""} onChange={notes => edit(i, { notes })} />}
      </div>;
    })}
    <div className="flex flex-wrap items-center justify-between gap-1">
      {quick && reply && <Button variant="ghost" size="sm" disabled={busy} onClick={reply}>
        <Reply />{ko ? "직접 답장" : "Write a reply"}
      </Button>}
      <Button variant="ghost" className="text-muted-foreground" size="sm" disabled={busy} onClick={() => send([])}>
        {ko ? "건너뛰기" : "Skip"}
      </Button>
      {!quick && <Button size="sm" disabled={busy || !answers.some(a => a.selected.length || a.notes?.trim())} onClick={() => send(answers)}>
        {ko ? "답변 보내기" : "Send answers"}
      </Button>}
    </div>
  </div></InlineResponse>;
}

export function QuestionCard({ questions, checkpointKey, busy, action, onSubmit, docked, usage, onStop, stopping }: {
  docked?: boolean;
  usage?: ReactNode;
  onStop?(): void;
  stopping?: boolean;
  questions: AskQuestion[];
  checkpointKey: string;
  busy: boolean;
  action?: TaskActionKind;
  onSubmit: (answers: QuestionAnswer[], skip: boolean) => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const prefix = `question:${checkpointKey}`;
  const [selected, setSelected] = useUpdateState<string[][]>(`${prefix}:selected`, () => questions.map(() => []));
  const [notes, setNotes] = useUpdateState<string[]>(`${prefix}:notes`, () => questions.map(() => ""));
  const [page, setPage] = useUpdateState(`${prefix}:page`, 0);
  const current = Math.max(0, Math.min(page, questions.length - 1));
  const items = useMemo(() => questions.map((q, i) => ({
    name: String(i), choices: q.options.map(option => ({ value: option.label })),
  })), [questions]);
  const progress = ko ? `질문 ${current + 1} / ${questions.length}` : undefined;
  const last = current === questions.length - 1;
  const answers = questions.map((q, i) => ({
    questionId: q.id, question: q.question, selected: selected[i] ?? [], notes: notes[i]?.trim() || undefined,
  }));
  const answered = answers.map(a => Boolean(a.selected.length || a.notes));
  const any = answered.some(Boolean);
  function submit() {
    if (any && !busy) onSubmit(answers, false);
  }

  return <Questionnaire.Root data-question-card aria-busy={busy} items={items} item={String(current)}
    onItemChange={name => { if (!busy) setPage(Number(name)); }}
    onSubmitCapture={event => { event.preventDefault(); event.stopPropagation(); if (last) submit(); }}
    onKeyDownCapture={event => {
      // Textarea notes are additive answers outside the primitive's radio group.
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      if (last) submit();
      else if (!busy && answered[current]) setPage(current + 1);
    }}
    data-pds-question={docked || undefined}
    className={cn("flex min-h-0 flex-col gap-2 bg-background px-1 font-sans [&>textarea]:shrink-0 [&>textarea]:rounded-(--pds-radius-surface) [&>textarea]:px-3.5", docked && "max-h-[min(33rem,69dvh,69cqh)] border-t")}>
    <div className="flex shrink-0 items-center justify-between">
      <Questionnaire.Progress className="text-xs font-medium text-muted-foreground tabular-nums"
        {...(ko && { "aria-label": "질문 진행 상황", "aria-valuetext": progress })}>{progress}</Questionnaire.Progress>
      {onStop && <Button type="button" variant="ghost" size="sm" className="ml-auto min-h-(--pds-touch) gap-1.5 text-muted-foreground"
        disabled={busy || stopping} onClick={onStop}>
        {stopping ? <Spinner /> : <Square aria-hidden className="size-3 fill-current" />}{ko ? "중지" : "Stop"}
      </Button>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconButton size="sm" disabled={busy} aria-label={ko ? "질문 옵션" : "Question request options"}><Ellipsis /></IconButton></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!last && <DropdownMenuItem disabled={!any} onSelect={submit}>{ko ? "현재까지의 답변 보내기" : "Send answers so far"}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => onSubmit([], true)}>{ko ? "모든 질문 건너뛰기" : "Skip entire request"}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <ScrollArea contentClassName="pb-1" viewportProps={{ "aria-label": ko ? "질문과 답변" : "Question and answers", tabIndex: 0 }}>
      {questions.map((q, i) => <Questionnaire.Item key={i} name={String(i)} multiple={q.multiSelect} className="min-w-0 outline-none">
        <Questionnaire.Title className="text-base leading-snug font-medium text-foreground">{q.question}</Questionnaire.Title>
        <Questionnaire.Description className={q.multiSelect ? "mt-1 text-sm text-muted-foreground" : "sr-only"}>
          {!q.options.length ? (ko ? "아래에 답변을 입력해 주세요." : "Write your answer below.") : q.multiSelect ? (ko ? "해당하는 항목을 모두 선택해 주세요." : "Select all that apply.") : (ko ? "하나를 선택하거나 직접 답변해 주세요." : "Choose one, or write your own answer.")}
        </Questionnaire.Description>
        <Questionnaire.Choices className="mt-3 grid divide-y divide-border rounded-2xl bg-muted empty:hidden">
          {q.options.map((option, index) => <Questionnaire.Choice key={index} value={option.label} disabled={busy}
            checked={answers[i].selected.includes(option.label)}
            onChange={event => {
              const checked = event.target.checked;
              setSelected(prev => questions.map((_, j) => {
                const picks = prev[j] ?? [];
                if (j !== i) return picks;
                if (!q.multiSelect) return [option.label];
                return checked ? [...picks, option.label] : picks.filter(value => value !== option.label);
              }));
            }}
            className="group/choice relative flex min-h-(--pds-touch) min-w-0 items-start gap-2.5 px-3 py-2.5 text-sm first:rounded-t-2xl last:rounded-b-2xl hover:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring data-checked:bg-accent data-disabled:opacity-50">
            <Questionnaire.ChoiceInput className="absolute inset-0 size-full cursor-pointer opacity-0" />
            <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-[5px] border border-input bg-background group-data-[type=radio]/choice:rounded-full group-data-checked/choice:border-primary group-data-checked/choice:bg-primary">
              {q.multiSelect ? <Check className="hidden size-3 text-primary-foreground group-data-checked/choice:block" /> :
                <span className="hidden size-1.5 rounded-full bg-primary-foreground group-data-checked/choice:block" />}
            </span>
            <Questionnaire.ChoiceLabel className="min-w-0 leading-snug wrap-anywhere [&>span+span]:text-xs/4">
              <OptionText option={option} />
            </Questionnaire.ChoiceLabel>
          </Questionnaire.Choice>)}
        </Questionnaire.Choices>
      </Questionnaire.Item>)}
    </ScrollArea>
    <AnswerField key={current} disabled={busy} value={notes[current] ?? ""}
      onChange={value => setNotes(prev => questions.map((_, j) => j === current ? value : prev[j] ?? ""))} />
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2">
      {usage && <div className="mr-auto min-w-0 max-w-full [&_button]:border-0 [&_button]:px-0 [&_button]:shadow-none">{usage}</div>}
      <div className={cn("flex min-h-11 flex-wrap items-center justify-end gap-2 [&>button]:relative [&>button]:h-8 [&>button]:rounded-xl [&>button]:after:absolute [&>button]:after:-inset-y-1.5 [&>button]:after:inset-x-0", !usage && "w-full")}>
        <Questionnaire.Previous render={<Button variant="outline" />} aria-label={ko ? "이전 질문" : "Previous question"} disabled={busy}>{ko ? "이전" : undefined}</Questionnaire.Previous>
        {!usage && <div className="flex-1" />}
        {!last && !answered[current] && <Questionnaire.Skip render={<Button variant="outline" />} disabled={busy}>{ko ? "건너뛰기" : undefined}</Questionnaire.Skip>}
        <Questionnaire.Next render={<Button />} aria-label={ko ? "다음 질문" : "Next question"} disabled={busy || !answered[current]}
          onClick={event => { event.preventDefault(); setPage(current + 1); }}>{ko ? "다음" : undefined}</Questionnaire.Next>
        <Questionnaire.Submit render={<Button />} disabled={busy || !any}>
          {action === "answer" && <Spinner />}{ko ? "답변 보내기" : "Send answers"}
        </Questionnaire.Submit>
      </div>
    </div>
    {action === "skipQuestion" && <span role="status" className="text-xs text-muted-foreground">{ko ? "질문을 건너뛰는 중…" : "Skipping questions…"}</span>}
  </Questionnaire.Root>;
}
