import { AGENT_KINDS } from "./events.js";
import { SelectedSkillsSchema } from "./skills.js";
import { z } from "zod";
import { AnswerSchema, InputAttachmentSchema } from "./requests.js";

// Interactive adapters constrain only the final worker response. Keep all
// keys required for providers with closed schemas. Readers tolerate missing
// optional background when importing older or unconstrained responses.
const section = { type: "array", items: { type: "string" } };
const workerFields = {
  pinkyReport: { type: "integer", enum: [2] },
  status: { type: "string", enum: ["completed", "incomplete", "failed"] },
  result: { type: "string" },
  unfinished: section, warnings: section, rollback: section, links: section, details: section,
};
export const workerOutputSchema = {
  type: "object", properties: workerFields, required: Object.keys(workerFields), additionalProperties: false,
};

export const EXECUTION_PROTOCOL = 1;
export const ExecutionIdSchema = z.string().uuid();
const PinkyBrainInputSchema = z.object({
  provider: z.enum(["codex", "claude"]), home: z.string().min(1), model: z.string().optional(),
  requestKey: z.number().int().positive(), timeZone: z.string().optional(), language: z.string().optional(),
  index: z.string().min(1), history: z.array(z.object({
    jobId: z.string().optional(), omitted: z.boolean().optional(), key: z.number().int().optional(), role: z.enum(["user", "assistant"]), text: z.string(),
    replyTo: z.object({ key: z.number().int(), role: z.enum(["user", "assistant"]).optional(), text: z.string().optional() }).optional(),
  })),
});
export type PinkyBrainInput = z.infer<typeof PinkyBrainInputSchema>;
export const ExecutionStartSchema = z.object({
  taskId: z.string().min(1), agent: z.enum(AGENT_KINDS),
  cwd: z.string().min(1), prompt: z.string(), resumeId: z.string().optional(),
  pinkyTool: z.object({ directory: z.string().min(1), runId: ExecutionIdSchema, brain: PinkyBrainInputSchema.optional() }).optional(),
  additionalDirectories: z.array(z.string()).optional(),
  providerHome: z.string().optional(), permission: z.string().optional(),
  model: z.string().optional(), effort: z.string().optional(),
  images: z.array(InputAttachmentSchema).optional(), messageId: z.string().optional(),
  interactive: z.boolean().optional(),
  operation: z.literal("compact").optional(),
}).strict();
export type ExecutionStart = z.infer<typeof ExecutionStartSchema>;
export const ExecutionCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("send"), skills: SelectedSkillsSchema, text: z.string(), images: z.array(InputAttachmentSchema).optional(), messageId: z.string() }),
  z.object({ kind: z.literal("steer"), text: z.string(), images: z.array(InputAttachmentSchema).optional() }),
  z.object({ kind: z.literal("answer"), answer: AnswerSchema }),
  z.object({ kind: z.literal("approve"), decision: z.string(), scope: z.string().optional(), requestId: z.string().optional(), recordReceipt: z.literal(true).optional() }),
  z.object({ kind: z.literal("interrupt") }),
  z.object({ kind: z.literal("cancel") }),
]);
export type ExecutionCommand = z.infer<typeof ExecutionCommandSchema>;
export type ExecutionCommandResult = "accepted" | "delivered" | "rejected" | "unknown";
