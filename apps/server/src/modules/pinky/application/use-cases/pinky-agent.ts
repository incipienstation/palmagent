import { checkDecision, type BrainContext, type Decision, type Observation, type Outcome, type Turn } from "../../domain/decision.js";
import type { Brain } from "../ports/outbound/brain.js";
import type { ContextSource, Journal, Messenger, PinkyTool, Scheduler, WorkerQueue } from "../ports/outbound/runtime.js";

export interface RuntimePorts {
  brainFor(turn: Turn): Brain;
  context: ContextSource;
  journal: Journal;
  workers: WorkerQueue;
  messages: Messenger;
  scheduler: Scheduler;
  tools(turn: Turn): readonly PinkyTool[];
  now(): number;
}

const maxCalls = 8;

/** One owner per store. Serialize each room through acceptance and message delivery.
 * A worker's eventual result enters as a new event with its own identity. */
export class PinkyAgent {
  private readonly rooms = new Map<string, Promise<void>>();
  constructor(private readonly ports: RuntimePorts) {}

  async recover(signal: AbortSignal) {
    return Promise.allSettled(this.ports.journal.pending().map(turn => this.run(turn, signal)));
  }

  async run(turn: Turn, signal: AbortSignal): Promise<Outcome> {
    signal.throwIfAborted();
    this.ports.journal.admit(turn);
    const input = structuredClone(turn);
    const rooms = this.rooms;
    const previous = rooms.get(input.roomId) ?? Promise.resolve();
    const result = previous.then(() => this.advance(input, signal));
    const tail = result.then(clean, clean);
    function clean() {
      if (rooms.get(input.roomId) === tail) rooms.delete(input.roomId);
    }
    rooms.set(input.roomId, tail);
    return result;
  }

  private async advance(turn: Turn, signal: AbortSignal): Promise<Outcome> {
    signal.throwIfAborted();
    const { journal, workers, messages, scheduler } = this.ports;
    const state = journal.read(turn);
    const outcome = state.decision && state.decision.type !== "tool_call"
      ? state.decision : await this.decide(turn, state.observations, state.decision, signal);
    if (state.delivered) return outcome;
    signal.throwIfAborted();
    switch (outcome.type) {
      case "reply": await messages.post(turn, outcome.message); break;
      case "clarify": await messages.post(turn, outcome.message, outcome.options); break;
      case "delegate":
        if (!state.enqueued) {
          await workers.enqueue(turn, outcome.assignment);
          journal.markEnqueued(turn);
        }
        signal.throwIfAborted();
        await messages.post(turn, outcome.acknowledgment);
        break;
      case "wait": await scheduler.schedule(turn, outcome.until, outcome.reason); break;
      case "silent": break;
    }
    journal.acknowledge(turn);
    return outcome;
  }

  private async decide(turn: Turn, observations: Observation[], pending: Decision | undefined, signal: AbortSignal): Promise<Outcome> {
    const { journal, context } = this.ports;
    let brain: Brain | undefined;
    const tools = this.ports.tools(turn);
    const available = new Map(tools.map(tool => [tool.name, tool]));
    if (available.size !== tools.length) throw new Error("Duplicate Pinky tool");
    for (;;) {
      signal.throwIfAborted();
      const step = observations.length;
      if (!pending) {
        const input: BrainContext = {
          ...context.read(turn), event: turn.event, now: this.ports.now(), observations,
          tools: step >= maxCalls ? [] : tools.map(({ name, description }) => ({ name, description })),
        };
        brain ??= this.ports.brainFor(turn);
        const value = await brain.think(structuredClone(input), signal);
        signal.throwIfAborted();
        const now = this.ports.now();
        pending = journal.commitDecision
          ? journal.commitDecision(turn, step, value, input.tools.map(tool => tool.name), now)
          : journal.decide(turn, step, checkDecision(value, { ...input, now }));
      }
      if (pending.type !== "tool_call") return pending;
      const tool = available.get(pending.name);
      if (!tool || step >= maxCalls) throw new Error("Pinky tool unavailable");
      const callId = JSON.stringify([turn.roomId, turn.eventId, step]);
      const result = await tool.execute(structuredClone(pending.args), callId, signal);
      observations.push({ call: pending, result: journal.observe(turn, step, result) });
      pending = undefined;
    }
  }
}
