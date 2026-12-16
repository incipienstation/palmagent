import { useContext } from "react";
import { PinkyChatActions } from "./PinkyChatActions";
import { Check, Reply } from "lucide-react";
import type { AskQuestionOption, PinkyChoice, PinkyPrompt, PinkyReplyTarget, QuestionAnswer } from "@palmagent/shared";
import { usePinkyLanguage } from "../pinky-language";
import { requestedAction } from "./ApprovalCard";
import type { ActivityControls } from "./PinkyActivity";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

function Options({ options, selected, choose, busy }: {
  options: AskQuestionOption[]; selected: string[]; choose?: (label: string) => void; busy?: boolean;
}) {
  return <div className="grid min-w-0 gap-1.5">
    {options.map(({ label, description }, i) => {
      const checked = selected.includes(label);
      return <button key={i} type="button" aria-pressed={checked} disabled={busy || !choose}
        onClick={() => choose?.(label)}
        className="flex min-h-11 w-full items-center gap-2 rounded-2xl bg-foreground/5 px-3.5 py-2 text-left text-[0.9375rem] leading-snug font-medium enabled:cursor-pointer enabled:hover:bg-foreground/10 focus-visible:control-focus disabled:text-muted-foreground aria-pressed:text-primary disabled:aria-pressed:text-primary">
        <span className="min-w-0 flex-1 wrap-anywhere">{label}
          {description && <span className="mt-0.5 block text-sm font-normal text-muted-foreground">{description}</span>}
        </span>
        {checked && <Check className="size-5 shrink-0" aria-hidden />}
      </button>;
    })}
  </div>;
}

export function PinkyClarification({ target }: { target: PinkyReplyTarget }) {
  const ko = usePinkyLanguage() === "ko";
  const chat = useContext(PinkyChatActions);
  const question = chat?.conversation?.clarifications.get(target.key);
  if (!question) return null;
  const { answerId, labels, selected } = question;
  return <>
    <Options options={labels.map(label => ({ label }))} selected={selected ? [selected] : []}
      choose={!selected && chat?.choose ? label => chat.choose?.(answerId, target.key, label) : undefined} />
    {!selected && chat?.reply && <Button variant="ghost" size="sm" className="self-start" onClick={() => chat.reply?.(target)}>
      <Reply />{ko ? "직접 답장" : "Write a reply"}
    </Button>}
  </>;
}

function Questions({ prompt: { id, questions }, controls, reply }: {
  prompt: Extract<PinkyPrompt, { kind: "question" }>; controls: ActivityControls; reply?: () => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  const { busy, act, drafts, updateDraft } = controls;
  const single = questions.length === 1;
  const quick = single && !questions[0].multiSelect && (questions[0].options.length > 0 || reply);
  const answers: QuestionAnswer[] = drafts[id] ?? questions.map(q => ({ question: q.question, selected: [] }));
  const send = (values: QuestionAnswer[]) => act({ type: "answer", id, answers: values });
  function edit(index: number, patch: Partial<QuestionAnswer>) {
    updateDraft(id, answers.map((a, i) => i === index ? { ...a, ...patch } : a));
  }
  return <div className="grid min-w-0 gap-1.5" aria-busy={busy}>
    {questions.map((q, i) => {
      const { selected, notes } = answers[i];
      return <div key={i} role="group" aria-label={q.question} className="grid min-w-0 gap-1.5">
        {!single && <span className="text-sm font-medium">{q.header || (ko ? `질문 ${i + 1}` : `Question ${i + 1}`)}</span>}
        {q.multiSelect && <span className="text-xs text-muted-foreground">{ko ? "여러 개 선택 가능" : "Select all that apply"}</span>}
        {!!q.options.length && <Options options={q.options} selected={selected} busy={busy} choose={label => {
          if (quick) return send([{question: q.question, selected: [label]}]);
          edit(i, { selected: selected.includes(label) ? selected.filter(value => value !== label)
            : q.multiSelect ? [...selected, label] : [label] });
        }} />}
        {!quick && <Textarea rows={1} className="field-sizing-content max-h-28 min-h-10 min-w-0 resize-none rounded-xl" disabled={busy}
          aria-label={ko ? "직접 작성한 답변 또는 추가 설명" : "Written answer or additional context"}
          placeholder={ko ? "답변 또는 추가 설명…" : "Answer or add context…"}
          value={notes ?? ""} onChange={event => edit(i, {notes: event.target.value})} />}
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
  </div>;
}

export function PinkyDecision({ controls, prompt, choice, reply }: {
  controls: ActivityControls; prompt?: PinkyPrompt; choice?: PinkyChoice; reply?: () => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  if (choice?.kind === "question")
    return <Options options={choice.options.map(label => ({label}))} selected={choice.selected} />;
  if (!choice && prompt?.kind === "question") return <Questions controls={controls} prompt={prompt} reply={reply} />;
  if (!choice && !prompt) return null;
  const review = (choice ?? prompt)?.kind === "review";
  const turn = choice?.kind === "permission" ? choice.turn : prompt?.kind === "permission" && prompt.tool === "permissions";
  const yes = review ? (ko ? "작업 시작" : "Start work") : turn ? (ko ? "이번 응답 동안 허용" : "Allow for this turn") : (ko ? "한 번 허용" : "Allow once");
  const no = review ? (ko ? "거절" : "Decline") : (ko ? "거부" : "Deny");
  return <>
    {!choice && prompt?.kind === "review" && <div>
      <p className="whitespace-pre-wrap">{prompt.assignment}</p>
      <p className="mt-1 text-xs text-muted-foreground">{[prompt.agent, prompt.permission].filter(Boolean).join(" · ")}</p>
    </div>}
    {!choice && prompt?.kind === "permission" && <div className="grid min-w-0 gap-1 text-sm">
      <span className="font-medium">{requestedAction({ tool: prompt.tool, input: prompt.details && JSON.parse(prompt.details) }, true, ko).title}</span>
      {prompt.reason && <p className="whitespace-pre-wrap">{prompt.reason}</p>}
      {prompt.details && <details>
        <summary className="cursor-pointer py-1 text-primary">{ko ? "요청 전체 보기" : "View full request"}</summary>
        <pre className="max-h-52 overflow-auto text-xs whitespace-pre-wrap select-text wrap-anywhere">{prompt.details}</pre>
      </details>}
    </div>}
    <Options options={[{label: yes}, {label: no}]} selected={choice ? [choice.allow ? yes : no] : []}
      busy={controls.busy} choose={!choice && prompt ? label => controls.act({ type: "permission", id: prompt.id, allow: label === yes }) : undefined} />
  </>;
}
