import type { PinkyLanguage } from "@palmagent/shared";

export const pinkyText = {
  en: {
    welcome: "What would you like to pick up today? I can find unfinished work or research an idea for one of your projects.",
    awaiting_approval: "needs approval",
    awaiting_input: "needs your input",
    openTask: "Open task",
    selections: "Selections",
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
    awaiting_approval: "승인 필요",
    awaiting_input: "답변 필요",
    openTask: "작업 열기",
    selections: "선택값",
    finished: "요청하신 작업을 마쳤어요.",
    failed: "요청하신 작업을 마치지 못했어요.",
    unconfirmed: "작업이 종료됐지만 결과를 확인하지 못했어요.",
    reminderTitle: "Pinky 리마인더",
    messageReminder: "다시 보려고 하셨던 메시지예요.",
    chatReminder: "이 대화를 다시 보실 시간이에요. 어떤 일부터 이어갈까요?",
    confirmReminder: (when: string) => `${when}에 알려드릴게요.`,
  },
} satisfies Record<PinkyLanguage, object>;
