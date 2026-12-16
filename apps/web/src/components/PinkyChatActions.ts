import { createContext } from "react";
import type { PinkyReplyTarget, TaskState } from "@palmagent/shared";
import type { pinkyConversation } from "../pinky-replies";

export type ChoosePinkyOption = (answerId: string, key: number, text: string) => void;

export const PinkyChatActions = createContext<{
  choose?: ChoosePinkyOption;
  conversation?: ReturnType<typeof pinkyConversation>;
  decisions?: import("./PinkyActivity").ActivityControls;
  insideReplies?: boolean;
  openReplies?: (target: PinkyReplyTarget, trigger: HTMLElement) => void;
  thread?: TaskState;
  projects?: TaskState[];
  reply?: (target: PinkyReplyTarget) => void;
  research?: () => void;
  researchProject?: (title: string) => void;
} | undefined>(undefined);
