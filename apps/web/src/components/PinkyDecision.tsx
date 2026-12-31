import { useContext } from "react";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { PinkyChatActions } from "./PinkyChatActions";
import { Reply } from "lucide-react";
import type { PinkyChoice, PinkyPrompt, PinkyReplyTarget, QuestionAnswer } from "@palmagent/shared";
import { usePinkyLanguage } from "../pinky-language";
import { DecisionActions, RequestDetails, requestedAction } from "@/design-system/product/Decision";
import type { ActivityControls } from "./PinkyActivity";
import { Button } from "./ui/button";
import { InlineQuestion, InlineOptions, InlineResponse } from "@/design-system/product/Question";

export function PinkyClarification({ target }: { target: PinkyReplyTarget }) {
  const ko = usePinkyLanguage() === "ko";
  const chat = useContext(PinkyChatActions);
  const question = chat?.conversation?.clarifications.get(target.key);
  if (!question) return null;
  const { answerId, labels, selected } = question;
  return <InlineResponse answered={!!selected}>
    <InlineOptions options={labels.map(label => ({ label }))} selected={selected ? [selected] : []}
      choose={!selected && chat?.choose ? label => chat.choose?.(answerId, target.key, label) : undefined} />
    {!selected && chat?.reply && <Button variant="ghost" size="sm" className="self-start" onClick={() => chat.reply?.(target)}>
      <Reply />{ko ? "직접 답장" : "Write a reply"}
    </Button>}
  </InlineResponse>;
}

export function PinkyDecision({ controls, prompt, choice, reply, showQuestions }: {
  controls: ActivityControls; prompt?: PinkyPrompt; choice?: PinkyChoice; reply?: () => void; showQuestions?: boolean;
}) {
  const ko = usePinkyLanguage() === "ko";
  if (choice?.kind === "question")
    return <InlineResponse answered><InlineOptions options={choice.options.map(label => ({ label }))} selected={choice.selected} /></InlineResponse>;
  if (!choice && prompt?.kind === "question") return <InlineQuestion
    questions={prompt.questions} showQuestions={showQuestions} draft={controls.drafts[prompt.id]} busy={controls.pending(prompt.id)} reply={reply}
    change={answers => controls.updateDraft(prompt.id, answers)}
    send={answers => controls.act({ type: "answer", id: prompt.id, answers })} />;
  if (!choice && !prompt) return null;
  const review = (choice ?? prompt)?.kind === "review";
  const turn = choice?.kind === "permission" ? choice.turn : prompt?.kind === "permission" && prompt.tool === "permissions";
  return <div className="mt-1 grid min-w-0 gap-2">
    {!choice && prompt?.kind === "review" && <div>
      <p className="whitespace-pre-wrap">{prompt.assignment}</p>
      <p className="mt-1 text-xs text-muted-foreground">{[prompt.agent, prompt.permission].filter(Boolean).join(" · ")}</p>
    </div>}
    {!choice && prompt?.kind === "permission" && <div className="grid min-w-0 gap-1 text-sm">
      <span className="font-medium">{requestedAction({ tool: prompt.tool, input: prompt.details && JSON.parse(prompt.details) }, true, ko).title}</span>
      {prompt.reason && <p className="whitespace-pre-wrap">{prompt.reason}</p>}
      {prompt.details && <Disclosure>
        <DisclosureTrigger>{ko ? "요청 전체 보기" : "View full request"}</DisclosureTrigger>
        <DisclosureContent><RequestDetails full={prompt.details} /></DisclosureContent>
      </Disclosure>}
    </div>}
    <DecisionActions review={review} turn={turn} selected={choice?.allow}
      busy={!prompt || controls.pending(prompt.id)}
      onDecision={decision => prompt && controls.act({ type: "permission", id: prompt.id, allow: decision === "approve" })} />
  </div>;
}
