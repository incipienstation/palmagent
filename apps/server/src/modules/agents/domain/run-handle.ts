import type { InputAttachment, SkillSelection, AnswerRequest } from "@palmagent/shared";

/** A live use-case handle for an executing agent turn. */
export interface RunHandle {
  /** A retained worker command is replayable only under this same journal identity. */
  workerCommand?: (id: string, body: import("@palmagent/shared/executions").ExecutionCommand, accepted: () => void) =>
    Promise<"delivered" | "rejected" | "unknown">;
  send?: (text: string, images: InputAttachment[] | undefined, messageId: string, skills?: SkillSelection[]) => Promise<"delivered" | "rejected" | "unknown">;
  steer: (text: string, images?: InputAttachment[]) => boolean;
  interrupt: () => boolean;
  approve: (decision: string, scope?: string, requestId?: string) => boolean;
  confirmApproval?: (decision: "approve" | "deny", requestId: string, scope?: string) => Promise<boolean>;
  answer: (req: AnswerRequest) => boolean | Promise<boolean>;
  cancel: () => void;
  done: Promise<void>;
}
