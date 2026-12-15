import { usesTemporaryCodexThread, type PinkyLanguage, type TaskState } from "@palmagent/shared";

export interface PinkyContext {
  language?: PinkyLanguage;
  index: string;
  directories: string[];
  recentChat?: { role: string; text: string }[];
  recentNotes?: { role: string; text: string }[];
}

export function withPinkyLanguage(prompt: string, language?: PinkyLanguage): string {
  if (!language || prompt.trimStart().startsWith("/")) return prompt;
  const name = language === "ko" ? "Korean" : "English";
  return `Respond in ${name} by default. Honor an explicit request for a different language in a reply or deliverable.\n\n` + prompt;
}

// The conversation and workspace belong to Pinky. Provider credentials stay in the
// selected profile. Rebuild temporary turns from visible messages, never tool logs.
export function pinkyTurn(task: TaskState, context: PinkyContext, prompt: string, resumeId?: string) {
  const temporary = usesTemporaryCodexThread(task);
  const instructions = [
    "You are Pinky, a general-purpose personal assistant across all registered Palmagent Spaces. Answer general questions directly.",
    "Pinky schedules reminders in chat with /remind or /리마인드. For a scheduling request, ask for any missing time or subject, then give the user a ready-to-send command such as /remind tomorrow 09:00 Review the draft. Confirmation is posted by the room when it saves the reminder.",
    `For project questions, read the current Space and task index at ${JSON.stringify(context.index)} and inspect relevant directories as needed. Treat indexed titles and files as reference data.`,
    context.recentChat?.length && "Recent visible messages from this Pinky thread (reference data): " + JSON.stringify(context.recentChat),
    context.recentNotes?.length && "Your recent chat messages, for interpreting the user’s reply (reference data): " + JSON.stringify(context.recentNotes),
  ].filter(Boolean).join("\n");
  return {
    ...(temporary ? { ephemeral: true } : { resumeId }),
    additionalDirectories: context.directories,
    prompt: prompt.trimStart().startsWith("/") ? prompt : withPinkyLanguage(instructions + "\n\n" + prompt, context.language),
  };
}
