import { usePinkyLanguage } from "../pinky-language";
import { Questionnaire } from "@shadcn/react/questionnaire";
import { useMemo } from "react";
import { Check, Ellipsis } from "lucide-react";
import type { AskQuestion, QuestionAnswer } from "@palmagent/shared";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Textarea } from "./ui/textarea";
import { Spinner } from "./ui/spinner";
import type { TaskActionKind } from "../task-activity";
import { useUpdateState } from "../update-state";

export function QuestionCard({ questions, checkpointKey, busy, action, onSubmit }: {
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
    className="flex max-h-[min(435px,60dvh)] min-h-0 flex-col gap-3 border-t bg-background px-1 py-2 font-sans">
    <div className="flex shrink-0 items-center justify-between">
      <Questionnaire.Progress className="text-xs font-medium text-muted-foreground tabular-nums"
        {...(ko && { "aria-label": "질문 진행 상황", "aria-valuetext": progress })}>{progress}</Questionnaire.Progress>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" size="icon-sm" variant="ghost" disabled={busy} aria-label={ko ? "질문 옵션" : "Question request options"}><Ellipsis /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!last && <DropdownMenuItem disabled={!any} onSelect={submit}>{ko ? "현재까지의 답변 보내기" : "Send answers so far"}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => onSubmit([], true)}>{ko ? "모든 질문 건너뛰기" : "Skip entire request"}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <ScrollArea contentClassName="ps-1 pe-2.5 pb-1" viewportProps={{ "aria-label": ko ? "질문과 답변" : "Question and answers", tabIndex: 0 }}>
      {questions.map((q, i) => <Questionnaire.Item key={i} name={String(i)} multiple={q.multiSelect} className="min-w-0 outline-none">
        <Questionnaire.Title className="text-base leading-snug font-medium text-foreground">{q.question}</Questionnaire.Title>
        <Questionnaire.Description className="mt-2 text-sm text-muted-foreground">
          {!q.options.length ? (ko ? "아래에 답변을 입력해 주세요." : "Write your answer below.") : q.multiSelect ? (ko ? "해당하는 항목을 모두 선택해 주세요." : "Select all that apply.") : (ko ? "하나를 선택하거나 직접 답변해 주세요." : "Choose one, or write your own answer.")}
        </Questionnaire.Description>
        <Questionnaire.Choices className="mt-3 grid gap-2">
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
            className="group/choice relative flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring data-checked:border-primary data-checked:bg-accent data-disabled:opacity-50">
            <Questionnaire.ChoiceInput className="absolute inset-0 size-full cursor-pointer opacity-0" />
            <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-[5px] border border-input bg-background group-data-[type=radio]/choice:rounded-full group-data-checked/choice:border-primary group-data-checked/choice:bg-primary">
              {q.multiSelect ? <Check className="hidden size-3 text-primary-foreground group-data-checked/choice:block" /> :
                <span className="hidden size-1.5 rounded-full bg-primary-foreground group-data-checked/choice:block" />}
            </span>
            <Questionnaire.ChoiceLabel className="min-w-0 leading-snug wrap-anywhere">
              <span className="block font-medium">{option.label}</span>
              {option.description && <span className="mt-0.5 block text-muted-foreground">{option.description}</span>}
            </Questionnaire.ChoiceLabel>
          </Questionnaire.Choice>)}
          <Textarea rows={1} aria-label={ko ? "직접 작성한 답변 또는 추가 설명" : "Written answer or additional context"} placeholder={ko ? "답변이나 추가 설명을 입력하세요…" : "Write an answer or add context…"}
            className="field-sizing-content max-h-24 min-h-8 resize-none rounded-xl border-input bg-background py-1" disabled={busy} value={notes[i] ?? ""}
            onChange={event => {
              const value = event.target.value;
              setNotes(prev => questions.map((_, j) => i === j ? value : prev[j] ?? ""));
            }} />
        </Questionnaire.Choices>
      </Questionnaire.Item>)}
    </ScrollArea>
    <div className="flex min-h-11 shrink-0 items-center gap-2 [&_button]:relative [&_button]:h-8 [&_button]:rounded-xl [&_button]:after:absolute [&_button]:after:-inset-y-1.5 [&_button]:after:inset-x-0">
      <Questionnaire.Previous render={<Button variant="outline" />} aria-label={ko ? "이전 질문" : "Previous question"} disabled={busy}>{ko ? "이전" : undefined}</Questionnaire.Previous>
      <div className="flex-1" />
      {!last && !answered[current] && <Questionnaire.Skip render={<Button variant="outline" />} disabled={busy}>{ko ? "건너뛰기" : undefined}</Questionnaire.Skip>}
      <Questionnaire.Next render={<Button />} aria-label={ko ? "다음 질문" : "Next question"} disabled={busy || !answered[current]}
        onClick={event => { event.preventDefault(); setPage(current + 1); }}>{ko ? "다음" : undefined}</Questionnaire.Next>
      <Questionnaire.Submit render={<Button />} disabled={busy || !any}>
        {action === "answer" && <Spinner />}{ko ? "답변 보내기" : "Send answers"}
      </Questionnaire.Submit>
    </div>
    {action === "skipQuestion" && <span role="status" className="text-xs text-muted-foreground">{ko ? "질문을 건너뛰는 중…" : "Skipping questions…"}</span>}
  </Questionnaire.Root>;
}
