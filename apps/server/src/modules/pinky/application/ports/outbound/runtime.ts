import type { BrainContext, Decision, Observation, Turn } from "../../../domain/decision.js";

export interface ContextSource {
  read(turn: Turn): Pick<BrainContext, "history" | "memory">;
}

export interface PinkyTool {
  readonly name: string;
  readonly description: string;
  /** Validate arguments and honor the same callId on retries after an uncertain write. */
  execute(args: Record<string, unknown>, callId: string, signal: AbortSignal): Promise<string>;
}

export interface Journal {
  /** Reject reuse of a room/event identity for different input. */
  admit(turn: Turn): void;
  read(turn: Turn): { observations: Observation[]; decision?: Decision; delivered: boolean; enqueued?: boolean };
  pending(): Turn[];
  markEnqueued(turn: Turn): void;
  acknowledge(turn: Turn): void;
  /** First decision wins. Terminal decisions are the durable delivery outbox. */
  // The native journal checks provider output against the admitted event
  // before writing the decision in the same transaction.
  commitDecision?(turn: Turn, step: number, decision: Decision, tools: string[], now: number): Decision;
  decide(turn: Turn, step: number, decision: Decision): Decision;
  observe(turn: Turn, step: number, result: string): string;
}

// Delivery may be retried after a crash. Each sink commits once per room/event.
// enqueue resolves on durable acceptance, before work begins or completes.
export interface WorkerQueue {
  enqueue(turn: Turn, assignment: string): Promise<void>;
}

export interface Messenger {
  post(turn: Turn, message: string, options?: string[]): Promise<void>;
}

export interface Scheduler {
  schedule(turn: Turn, until: number, reason: string): Promise<void>;
}
