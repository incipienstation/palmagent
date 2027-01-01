// Identities, accounts, permissions and delivery keys come from the host.
export type PinkyEvent =
  | { type: "message"; text: string }
  | { type: "worker_result"; jobId: string; outcome: "completed" | "failed" | "unconfirmed"; summary: string; details?: string[] }
  | { type: "wakeup"; reason: string };

export interface Turn {
  readonly roomId: string;
  readonly eventId: string;
  readonly event: PinkyEvent;
}

export type Decision =
  | { type: "reply"; message: string }
  | { type: "clarify"; message: string; options: string[] }
  | { type: "tool_call"; name: string; args: Record<string, unknown> }
  | { type: "delegate"; assignment: string; acknowledgment: string }
  | { type: "wait"; until: number; reason: string }
  | { type: "silent" };

export type Outcome = Exclude<Decision, { type: "tool_call" }>;
export interface Observation {
  readonly call: Extract<Decision, { type: "tool_call" }>;
  readonly result: string;
}

export interface BrainContext {
  readonly event: PinkyEvent;
  readonly now: number;
  readonly history: readonly { role: "user" | "assistant"; text: string }[];
  readonly memory: readonly string[];
  readonly tools: readonly { name: string; description: string }[];
  readonly observations: readonly Observation[];
}

// Validate at the runtime boundary too. A provider can be untyped or return a
// syntactically valid action outside the authority of the triggering event.
export function checkDecision(value: Decision, context: BrainContext): Decision {
  const text = (s: string) => typeof s === "string" && s.trim().length > 0 && s.length <= 32_000;
  const proactive = context.event.type === "wakeup";
  switch (value.type) {
    case "reply":
      if (text(value.message)) return { type: "reply", message: value.message };
      break;
    case "clarify": {
      if (context.event.type !== "message" || !text(value.message) || !Array.isArray(value.options)) break;
      const options = value.options.filter(text).map(label => label.trim());
      if (options.length >= 2 && options.length <= 5 && new Set(options).size === options.length &&
        options.every(label => label.length <= 160 && !/[\r\n]/.test(label)))
        return { type: "clarify", message: value.message, options };
      // A poorly formed list must not block the user's ability to answer in prose.
      return { type: "reply", message: value.message };
    }
    case "tool_call":
      if (context.tools.some(tool => tool.name === value.name) && value.args &&
          typeof value.args === "object" && !Array.isArray(value.args))
        return { type: "tool_call", name: value.name, args: value.args };
      break;
    case "delegate":
      if (context.event.type === "message" && text(value.assignment) && text(value.acknowledgment))
        return { type: "delegate", assignment: value.assignment, acknowledgment: value.acknowledgment };
      break;
    case "wait":
      if (proactive && Number.isSafeInteger(value.until) && value.until > context.now &&
          value.until <= 8_640_000_000_000_000 && text(value.reason))
        return { type: "wait", until: value.until, reason: value.reason };
      break;
    case "silent":
      if (proactive) return { type: "silent" };
  }
  throw new Error("Invalid or unauthorized Pinky decision");
}
