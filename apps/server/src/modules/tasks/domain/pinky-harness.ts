import { usesTemporaryCodexThread, type TaskState } from "@palmagent/shared";
import type { PinkyBrainInput } from "@palmagent/shared/executions";

export interface PinkyContext {
  directory: string;
  directories: string[];
  brain: PinkyBrainInput;
}

// Every new Pinky turn has a Brain. Only pre-migration executions can still
// contain the old tool-only descriptor and those reattach without a relaunch.
export function pinkyTurn(task: TaskState, context: PinkyContext, runId: string, prompt: string) {
  const { directory, directories, brain } = context;
  return { prompt, ephemeral: usesTemporaryCodexThread(task) || undefined, additionalDirectories: directories,
    pinkyTool: { directory, runId, brain } };
}
