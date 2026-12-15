import type { PinkyLanguage } from "@palmagent/shared";

const slashCommand = /^\/(remind|리마인드)(?=\s|$)/i;
const englishRequest = /^remind me\s+(?=in\s+\d|(?:today|tomorrow|(?:on\s+)?\d{4}-\d{2}-\d{2})\s+(?:at\s+)?\d)/i;
const koreanTime = /^(?:\d+\s*(?:분|시간|일)\s*후(?:에)?\s|(?:오늘|내일|\d{4}-\d{2}-\d{2})\s+(?:오전\s*|오후\s*)?\d)/;
const koreanRequest = /(?:하라고\s+알려\s*줘|\s+리마인드\s*해\s*줘)[.!]?$/;

function reminderInput(input: string) {
  const command = slashCommand.exec(input);
  if (command) return { args: input.slice(command[0].length).trim(), locale: command[1] === "리마인드" ? "ko" as const : "en" as const };
  const english = englishRequest.exec(input);
  if (english) return { args: input.slice(english[0].length).replace(/^on\s+/i, ""), locale: "en" as const };
  if (koreanTime.test(input) && koreanRequest.test(input)) return { args: input.replace(koreanRequest, "").trim(), locale: "ko" as const };
}

export function isPinkyReminderCommand(text: string): boolean {
  const input = text.trim();
  if (slashCommand.test(input)) return true;
  // Hand incomplete conversational requests to Pinky so it can ask for the missing detail.
  return !!reminderInput(input) && "at" in parsePinkyReminderCommand(input, Date.now());
}

type ParsedReminder = { at: number; topic: string; locale: "en" | "ko" } | { error: string };

export function parsePinkyReminderCommand(text: string, now: number, language?: PinkyLanguage): ParsedReminder {
  const input = reminderInput(text.trim());
  const ko = (language ?? input?.locale) === "ko";
  const syntax = ko
    ? "예: /리마인드 30분 후 초안 확인 또는 /리마인드 내일 09:00 초안 확인"
    : "Try /remind 30m Review the draft or /remind tomorrow 09:00 Review the draft.";
  if (!input) return { error: syntax };
  if (text.trim().length > 2000) return { error: ko ? "2,000자 이내로 입력해 주세요." : "Use 2,000 characters or fewer." };
  const { args, locale } = input;
  const relative = /^(?:in\s+)?(\d+)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|분|시간|일)(?=후(?:에)?(?:\s|$)|\s|$)/i.exec(args);
  let at: number;
  let topic: string;
  if (relative) {
    topic = args.slice(relative[0].length).trim().replace(/^후(?:에)?(?:\s+|$)/, "");
    const unit = relative[2]!.toLowerCase();
    const minutes = unit === "분" || unit.startsWith("m") ? 1 : unit === "시간" || unit.startsWith("h") ? 60 : 1440;
    at = now + Number(relative[1]) * minutes * 60_000;
  } else {
    const dayToken = /^(tomorrow|today|내일|오늘|\d{4}-\d{2}-\d{2})\s+(?:at\s+)?/i.exec(args);
    if (!dayToken) return { error: syntax };
    const rest = args.slice(dayToken[0].length);
    const meridiem = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s|$)/i.exec(rest);
    const clock = /^(\d{1,2}):(\d{2})(?:에)?(?=\s|$)/.exec(rest);
    const spoken = /^(오전|오후)?\s*(\d{1,2})시(?:\s*(\d{1,2})분)?(?:에)?(?=\s|$)/.exec(rest);
    const time = meridiem ?? clock ?? spoken;
    if (!time) return { error: syntax };
    let hour = Number(meridiem?.[1] ?? clock?.[1] ?? spoken?.[2]);
    const minute = Number(meridiem?.[2] ?? clock?.[2] ?? spoken?.[3] ?? 0);
    const period = meridiem?.[3]?.toLowerCase() ?? spoken?.[1];
    if (period) {
      if (hour < 1 || hour > 12) return { error: syntax };
      hour = hour % 12 + (period === "오후" || period === "pm" ? 12 : 0);
    }
    topic = rest.slice(time[0].length).trim();
    const day = dayToken[1]!.toLowerCase();
    const target = new Date(now);
    if (day === "tomorrow" || day === "내일") target.setDate(target.getDate() + 1);
    if (/^\d/.test(day)) {
      const [year, month, date] = day.split("-").map(Number);
      target.setFullYear(year!, month! - 1, date!);
      if (target.getFullYear() !== year || target.getMonth() + 1 !== month || target.getDate() !== date) return { error: syntax };
    }
    target.setHours(hour, minute, 0, 0);
    if (target.getHours() !== hour || target.getMinutes() !== minute) return { error: syntax };
    at = target.getTime();
  }
  if (englishRequest.test(text.trim())) {
    if (!/^to\s+/i.test(topic)) return { error: syntax };
    topic = topic.replace(/^to\s+/i, "");
  }
  if (!topic) return { error: syntax };
  if (!Number.isFinite(new Date(at).getTime()) || at <= now) return { error: ko ? "미래의 시간을 입력해 주세요." : "Choose a future reminder time." };
  return { at, topic, locale };
}
