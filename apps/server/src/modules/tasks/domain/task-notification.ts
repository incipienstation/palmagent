import type { PinkyLanguage, QuestionRequest } from "@palmagent/shared";

export type TaskNotification =
  | { kind: "input"; question: QuestionRequest }
  | { kind: "approval" | "failed" }
  | { kind: "finished"; prUrl?: string };

export function taskNotificationText(note: TaskNotification, language: PinkyLanguage = "en") {
  const ko = language === "ko";
  switch (note.kind) {
    case "approval": return ko
      ? { status: "승인 필요", body: "승인을 기다리고 있어요." }
      : { status: "needs approval", body: "The agent is waiting for your decision." };
    case "failed": return ko
      ? { status: "실패", body: "오류가 발생했어요. 대화에서 내용을 확인해 주세요." }
      : { status: "failed", body: "The turn errored — open to inspect." };
    case "finished": return ko
      ? { status: "완료", body: note.prUrl ? `작업을 마쳤어요. PR: ${note.prUrl}` : "작업을 마쳤어요." }
      : { status: "finished", body: note.prUrl ? `Done. PR: ${note.prUrl}` : "Turn finished — task is idle." };
    case "input": {
      const questions = note.question.questions;
      const text = questions?.[0]?.question?.trim() || (ko ? "답변을 기다리고 있어요." : "The agent is asking you a question.");
      const count = (questions?.length ?? 0) - 1;
      const extra = count > 0 ? ko ? ` (외 ${count}개)` : ` (+${count} more)` : "";
      return { status: ko ? "답변 필요" : "needs your input", body: (text.length > 80 ? text.slice(0, 77) + "…" : text) + extra };
    }
  }
}
