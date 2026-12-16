import { createContext } from "react";
import type { PinkyReplyTarget, TaskState } from "@palmagent/shared";
import type { PinkyReplyBranch } from "../pinky-replies";

export const PinkyChatActions = createContext<{
  decisions?: import("./PinkyActivity").ActivityControls;
  insideReplies?: boolean;
  branches?: Map<number, PinkyReplyBranch>;
  openReplies?: (target: PinkyReplyTarget, trigger: HTMLElement) => void;
  thread?: TaskState;
  projects?: TaskState[];
  reply?: (target: PinkyReplyTarget) => void;
  research?: () => void;
  researchProject?: (title: string) => void;
} | undefined>(undefined);
