import { z } from "zod";
import type { AnswerRequest, QuestionRequest } from "@palmagent/shared";

const questions = z.array(z.object({
  title: z.string().trim().min(1), options: z.array(z.string()).nullish(),
})).min(1);

export const messagePhase = (phase: unknown) => phase === "commentary" ? "progress"
  : phase === "partial_answer" ? "partial" : phase === "final_answer" ? "final" : undefined;

// The RPC stream and native rollouts spell the envelope differently.
// Only structured async messages represent questions. Plain notices stay text.
export function codexQuestion(item?: { id?: unknown; delivery?: unknown; questions?: unknown }): QuestionRequest | undefined {
  if (item?.delivery !== "async" || typeof item.id !== "string" || !item.id) return;
  const parsed = questions.safeParse(item.questions);
  if (!parsed.success) return;
  return { requestId: "async:" + item.id, questions: parsed.data.map((q, index) => ({
    id: String(index), question: q.title, options: (q.options ?? []).map(label => ({ label })),
  })) };
}

export function codexRpcQuestion(requestId: string, items: QuestionRequest["questions"]): QuestionRequest {
  return { requestId, questions: items.map(q => ({
    id: q.id, question: q.question, header: q.header, options: q.options ?? [],
  })) };
}

export function codexAnswer(question: QuestionRequest, req: AnswerRequest) {
  const answers: Record<string, { answers: string[] }> = {};
  let matched = 0;
  for (const q of question.questions) {
    if (!q.id) return;
    const matching = req.answers.filter(a => a.questionId ? a.questionId === q.id : a.question === q.question);
    // Legacy clients can identify unique question text, but must not guess
    // when two provider questions have the same wording.
    const a = matching[0];
    if (matching.length > 1 || (a && !a.questionId && question.questions.filter(other => other.question === q.question).length > 1)) return;
    if (a) matched++;
    const values = [...(a?.selected ?? []), ...[a?.notes?.trim(), req.response?.trim()].filter((s): s is string => !!s)];
    if (values.length) answers[q.id] = { answers: values };
  }
  if (req.requestId.startsWith("async:")) {
    const replies = question.questions.map(q => ({ question: q.question, answers: answers[q.id!]?.answers ?? [] }));
    const skipped = !Object.keys(answers).length;
    if (matched !== req.answers.length || (skipped && matched)) return;
    const text = skipped ? "User skipped these questions: " : "User answers: ";
    return { text: text + JSON.stringify(replies) };
  }
  return { answers };
}
