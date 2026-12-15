import type { PinkyLanguage } from "@palmagent/shared";

export const pinkyText = {
  en: {
    welcome: "What would you like to pick up today? I can find unfinished work or research an idea for one of your projects.",
    decisions: "These tasks need a decision.",
    awaiting_approval: "needs approval",
    awaiting_input: "needs your input",
    openTask: "Open task",
    suggestion: {
      awaiting_approval: (name: string) => `“${name}” is waiting for your approval. Want me to look at what it needs?`,
      awaiting_input: (name: string) => `“${name}” is waiting for your input. Want me to look at what it needs?`,
      merged: (name: string) => `The pull requests for “${name}” have merged. Shall we check whether anything is left before archiving it?`,
      quiet: (name: string) => `“${name}” has been quiet for a week. Would you like to pick it up again?`,
    },
    finished: "I’ve finished the work you asked for.",
    failed: "I couldn’t finish this request.",
    unconfirmed: "The run ended before I could confirm the result.",
    reminderTitle: "Pinky reminder",
    messageReminder: "Here’s the message you wanted to revisit.",
    chatReminder: "You asked me to bring this conversation back. What would you like to do next?",
    confirmReminder: (when: string) => `I’ll remind you on ${when}.`,
  },
  ko: {
    welcome: "오늘은 어떤 일을 이어갈까요? 남은 일을 찾아보거나 프로젝트에 적용할 아이디어를 조사해 드릴게요.",
    decisions: "확인이 필요한 작업을 모았어요.",
    awaiting_approval: "승인 필요",
    awaiting_input: "답변 필요",
    openTask: "작업 열기",
    suggestion: {
      awaiting_approval: (name: string) => `‘${name}’ 작업에서 승인을 기다리고 있어요. 어떤 내용인지 살펴볼까요?`,
      awaiting_input: (name: string) => `‘${name}’ 작업에서 답변을 기다리고 있어요. 어떤 내용인지 살펴볼까요?`,
      merged: (name: string) => `‘${name}’ 작업의 PR이 모두 머지됐어요. 보관하기 전에 남은 일이 있는지 확인할까요?`,
      quiet: (name: string) => `‘${name}’ 작업에 최근 일주일 동안 새 활동이 없었어요. 다시 이어갈까요?`,
    },
    finished: "요청하신 작업을 마쳤어요.",
    failed: "요청하신 작업을 마치지 못했어요.",
    unconfirmed: "작업이 종료됐지만 결과를 확인하지 못했어요.",
    reminderTitle: "Pinky 리마인더",
    messageReminder: "다시 보려고 하셨던 메시지예요.",
    chatReminder: "이 대화를 다시 보실 시간이에요. 어떤 일부터 이어갈까요?",
    confirmReminder: (when: string) => `${when}에 알려드릴게요.`,
  },
} satisfies Record<PinkyLanguage, object>;
