import { createContext } from "react";
import type { PinkyReplyTarget, TaskState } from "@palmagent/shared";
import type { pinkyConversation } from "@/pages/conversation/model/pinky-replies";

export type ChoosePinkyOption = (answerId: string, key: number, text: string) => void;

export const PinkyChatActions = createContext<{
  choose?: ChoosePinkyOption;
  conversation?: ReturnType<typeof pinkyConversation>;
  decisions?: import("../../model/useActivityControls").ActivityControls;
  insideReplies?: boolean;
  openReplies?: (target: PinkyReplyTarget, trigger: HTMLElement) => void;
  thread?: TaskState;
  projects?: TaskState[];
  archiveSubject?(task: TaskState): string;
  reply?: (target: PinkyReplyTarget) => void;
} | undefined>(undefined);
