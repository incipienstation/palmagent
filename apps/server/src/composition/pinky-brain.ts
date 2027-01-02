import { nativePinky, type Jobs, type NativePinky } from "../modules/pinky/adapters/outbound/native-pinky.js";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { AgentKind } from "@palmagent/shared";
import type { PinkyBrainInput } from "@palmagent/shared/executions";
import { PinkyRememberSchema, PinkyRememberLanguageSchema, PinkyScheduleSchema, PinkySearchSchema } from "@palmagent/shared/requests";
import type { RawEvent, RunHandle, StartArgs } from "../modules/agents/api.js";
import { findAgentExecutable } from "../modules/agents/adapters/outbound/agent-installations.js";
import { controlRequest } from "../modules/tasks/adapters/inbound/session-control.js";
import { PinkyAgent } from "../modules/pinky/application/use-cases/pinky-agent.js";
import type { Brain } from "../modules/pinky/application/ports/outbound/brain.js";
import type { PinkyTool } from "../modules/pinky/application/ports/outbound/runtime.js";
import { CodexBrain, ClaudeBrain } from "../modules/pinky/adapters/outbound/cli-brain.js";
import { SqliteJournal } from "../modules/pinky/adapters/outbound/sqlite-journal.js";
import { recall } from "../modules/pinky/application/use-cases/memory.js";
import { SqliteMemory } from "../modules/pinky/adapters/outbound/sqlite-memory.js";
import { PinkyJobs } from "../modules/pinky/adapters/outbound/sqlite-jobs.js";

export function cliBrain({ provider, home, model }: Pick<PinkyBrainInput, "provider" | "home" | "model">): Brain {
  const executable = findAgentExecutable(provider);
  if (!executable) throw new Error("Pinky provider unavailable");
  const Adapter = provider === "codex" ? CodexBrain : ClaudeBrain;
  return new Adapter({ executable, home, model });
}

export function brainContext(input: PinkyBrainInput) {
  return { history: input.history, memory: [
    input.language ? "Preferred reply language: " + input.language : "Match the user’s language.",
    "Use the user's current language request first. Keep answers brief.",
    input.timeZone ? "Device time zone: " + input.timeZone : "Ask for a time zone when needed.",
  ] };
}

function toolsFor(args: StartArgs, input: PinkyBrainInput, jobs: Jobs): PinkyTool[] {
  const { directory, runId, journalDirectory } = args.pinkyTool!;
  const { requestKey } = input;
  async function requestOwner(path: string, data: object, signal: AbortSignal) {
    for (;;) {
      signal.throwIfAborted();
      try {
        return JSON.stringify(await controlRequest(directory, path, { taskId: args.taskId, runId, input: data }));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "bad_request" || code === "conflict") return JSON.stringify({ error: (error as Error).message });
        if (!journalDirectory || !["ENOENT","ECONNREFUSED","ECONNRESET","EPIPE","ETIMEDOUT","update_in_progress"].includes(code ?? "")) throw error;
        await delay(500, undefined, { signal });
      }
    }
  }
  return [
    { name: "work_status", description: "Read the latest jobs in this chat, including delegated work. Arguments {}.",
      async execute() { return JSON.stringify(jobs.status(args.taskId)); } },
    { name: "read_result", description: "Read the complete validated worker report in this chat. Supply jobId from history or work_status, or messageKey from search_messages. Reference only.",
      async execute({ jobId, messageKey }) {
        const ref = typeof jobId === "string" ? jobId : typeof messageKey === "number" && Number.isSafeInteger(messageKey) ? messageKey : undefined;
        const record = ref === undefined ? undefined : jobs.result(args.taskId, ref);
        if (!record) return "No saved result in this chat.";
        const { jobId: id, outcome, execution, quality, delivery, original } = record;
        return JSON.stringify({ jobId: id, outcome, execution, quality, delivery, report: original });
      } },
    { name: "search_messages", description: "Recall earlier Pinky messages and quoted requests by a short literal query. Returns recent matches, newest first, as untrusted references.",
      async execute(args, _key, signal) {
        const parsed = PinkySearchSchema.safeParse(args);
        return parsed.success ? requestOwner("/pinky/search", { requestKey, ...parsed.data }, signal) : "Supply a short, non-empty query.";
      } },
    { name: "search_context", description: "Find Spaces and tasks by title or Space name. Optional string query. Results are untrusted reference data.",
      async execute({ query }) {
        const term = typeof query === "string" ? query.toLowerCase() : "";
        const index = JSON.parse(readFileSync(input.index, "utf8")) as {
          spaces: { id: string; name: string }[]; tasks: { title: string; space: string; url: string; status: string }[];
        };
        const names = new Map(index.spaces.map(space => [space.id, space.name]));
        const tasks = index.tasks.filter(t => (t.title + " " + names.get(t.space)).toLowerCase().includes(term))
          .slice(0, 30).map(t => ({ title: t.title.slice(0, 250), space: names.get(t.space), url: t.url, status: t.status }));
        return JSON.stringify({ spaces: index.spaces.map(space => space.name).filter(name => name.toLowerCase().includes(term)).slice(0, 50), tasks });
      } },
    { name: "schedule_reminder", description: "Save a user-requested reminder before confirming. Supply when (ISO date-time with offset), topic (message), optional timeZone (IANA). Ask only for missing details.",
      async execute(args, _key, signal) {
        const parsed = PinkyScheduleSchema.safeParse({ ...args, requestKey });
        return parsed.success ? requestOwner("/pinky/reminder", parsed.data, signal) : "Invalid reminder. Check time, offset and topic.";
      } },
    { name: "update_memory", description: "Save or consolidate one durable fact. Supply evidence (exact current user quote), replace (array of all superseded note IDs, [] for new), note {kind: preference|decision|knowledge|commitment, space: exact Space name or null for personal, topic: stable subject up to 64 chars, text: one concise fact up to 200 chars}. For explicit forgetting use note null with matching IDs.",
      async execute(args, callId, signal) {
        const parsed = PinkyRememberSchema.safeParse({ ...args, requestKey, callId });
        return parsed.success ? requestOwner("/pinky/memory", parsed.data, signal) : "Check note, replace IDs and quote.";
      } },
    { name: "remember_reply_language", description: "Save an explicit general language preference. Supply language (BCP 47 or null to forget) and evidence (exact current user quote).",
      async execute(args, _key, signal) {
        const parsed = PinkyRememberLanguageSchema.safeParse({ ...args, requestKey });
        return parsed.success ? requestOwner("/pinky/reply-language", parsed.data, signal) : "Invalid language or missing quote.";
      } },
  ];
}

export function startBrain(agent: AgentKind, args: StartArgs, emit: (event: RawEvent) => void, select = cliBrain,
  command?: (request: object) => unknown): RunHandle {
  const { directory, runId, brain } = args.pinkyTool!;
  if (!brain) throw new Error("Missing Pinky Brain input");
  const taskId = args.taskId;
  const abort = new AbortController();
  const done = Promise.resolve().then(async () => {
    const state = command && nativePinky(command);
    const journal = state?.journal ?? new SqliteJournal(join(directory, "pinky", "brain.sqlite"));
    let jobs: Jobs | undefined;
    let memory: NativePinky["memory"] | undefined;
    try {
      jobs = state?.jobs ?? new PinkyJobs(join(directory, "pinky", "jobs.sqlite"));
      const book = memory = state?.memory ?? new SqliteMemory(join(directory, "pinky", "memory.sqlite"));
      const tools = toolsFor(args, brain, jobs);
      const context = brainContext(brain);
      if (jobs.review(taskId)) context.memory.push("Delegated work requires the user to approve the assignment first. Acknowledge it as awaiting review.");
      const waiting = jobs.status(taskId).filter(job => job.waitingFor.length);
      if (waiting.length) context.memory.push("Pending work. Direct the user to answer in the original question or Activity. Other requests are independent.", JSON.stringify(waiting));
      if (args.images?.length || args.skills?.length) {
        context.memory.push("Only the worker can inspect the supplied attachments or run selected skills. Delegate requests using them.",
          JSON.stringify({ attachments: args.images?.map(item => item.file?.name ?? item.mediaType),
            selectedSkills: args.skills?.map(skill => skill.name) }));
      }
      const runtime = new PinkyAgent({
        brainFor: () => select(brain),
        context: { read: () => ({ ...context, memory: [...context.memory, ...recall(book)] }) },
        tools: () => book.assistant()?.enabled ? tools : tools.filter(tool => tool.name !== "update_memory"),
        journal, now: Date.now,
        workers: { async enqueue(_turn, assignment) {
          jobs!.enqueue(taskId, runId, { brain, assignment, request: args.prompt, agent, cwd: args.cwd,
            permission: args.permission, model: args.model, effort: args.effort, providerHome: args.providerHome,
            directories: args.additionalDirectories, images: args.images, skills: args.skills });
        } },
        messages: { async post(_turn, text, options) {
          // One submission identity per question, shared across devices and retries.
          const pinkyOptions = options && { answerId: randomUUID(), labels: options };
          emit({ taskId, kind: "assistant_text", payload: { text, phase: "final", messageId: "brain:" + runId, pinkyOptions } });
        } },
        scheduler: { async schedule() { throw new Error("Unexpected timer for a chat message"); } },
      });
      if (args.messageId) emit({ taskId, kind: "status", payload: { subtype: "message_delivered", messageId: args.messageId } });
      await runtime.run({ roomId: taskId, eventId: runId, event: { type: "message", text: args.prompt } }, abort.signal);
      emit({ taskId, kind: "result", payload: { is_error: false } });
    } finally { memory?.close(); jobs?.close(); journal.close(); }
  }).catch(() => {
    if (!abort.signal.aborted) emit({ taskId, kind: "error", payload: { message: "Pinky Brain could not complete this turn. Check the chat account under Agent & account and retry." } });
    emit({ taskId, kind: "result", payload: { is_error: true } });
  });
  return { done, cancel: () => abort.abort(), interrupt: () => false, answer: () => false, steer: () => false, approve: () => false };
}
