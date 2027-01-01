import { Description, DescriptionList } from "@/shared/ui/patterns/DescriptionList";
import { usePinkyLanguage } from "@/pinky-language";
import { useContext, useState } from "react";
import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { PinkyMessage } from "./pinky/PinkyMessage";
import { UserBubble } from "./ChatMessage";
import { CircleHelp } from "lucide-react";
import type { AskQuestion, QuestionAnswer } from "@palmagent/shared";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@/shared/ui/trace";

export function QuestionRecord({ questions = [], submission, expanded, onToggle }: {
  questions?: AskQuestion[];
  submission?: Record<string, unknown>;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  const korean = usePinkyLanguage() === "ko";
  const [localOpen, setLocalOpen] = useState(false);
  const answers: QuestionAnswer[] = Array.isArray(submission?.answers) ? submission.answers.slice() : [];
  const response = typeof submission?.response === "string" ? submission.response.trim() : "";
  const entries = questions.map(question => {
    // Text-only histories can contain identical prompts. Consume each answer once.
    const index = answers.findIndex(answer => answer.questionId && question.id
      ? answer.questionId === question.id : answer.question === question.question);
    const match = index >= 0 ? index : answers.findIndex(answer => !answer.questionId && !answer.question);
    const answer = match >= 0 ? answers.splice(match, 1)[0] : undefined;
    return { prompt: question.question, answer, options: question.options };
  });
  for (const answer of answers) entries.push({ prompt: answer.question, answer, options: [] });
  if (useContext(PinkyChatActions)) return <>
    {entries.map(({ prompt, answer }, i) => {
      const text = [...(answer?.selected ?? []), answer?.notes].filter(Boolean).join("\n");
      return <div key={i}>
        {prompt && <PinkyMessage><p className="whitespace-pre-wrap">{prompt}</p></PinkyMessage>}
        {text && <PinkyMessage self><UserBubble pinky text={text} /></PinkyMessage>}
      </div>;
    })}
    {response && <PinkyMessage self><UserBubble pinky text={response} /></PinkyMessage>}
    {submission && !response && !entries.some(({ answer }) => answer?.selected?.length || answer?.notes) &&
      <p className="mb-2 px-2 text-sm text-muted-foreground">{korean ? "질문을 건너뛰었어요" : "Question skipped"}</p>}
  </>;
  const title = entries.length ? `Asked ${entries.length} ${entries.length === 1 ? "question" : "questions"}` : "Question request";
  return <Trace className="mb-3">
    <TraceCollapsible open={expanded ?? localOpen} onOpenChange={onToggle ?? setLocalOpen}>
      <TraceCollapsibleTrigger className="min-h-11">
        <TraceLine><TraceIcon><CircleHelp /></TraceIcon><TraceTitle>{title}</TraceTitle></TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <DescriptionList layout="stacked">
          {entries.map(({ prompt, answer, options }, index) => <Description key={index} label={<span className="whitespace-pre-wrap">{prompt || `Question ${index + 1}`}</span>}>
            <span className="whitespace-pre-wrap">{submission
              ? [...(answer?.selected ?? []), answer?.notes].filter(Boolean).join("\n") || (response ? undefined : "(skipped)")
              : options.map(option => option.label).join(" · ")}</span>
          </Description>)}
        </DescriptionList>
        {response && <p className="text-sm whitespace-pre-wrap wrap-anywhere text-foreground">{response}</p>}
        {!entries.length && submission && !response && <p className="text-sm">(skipped)</p>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}
