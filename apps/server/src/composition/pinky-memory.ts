import type { NativePinky } from "../modules/pinky/adapters/outbound/native-pinky.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { z } from "zod";
import { taskTitle, type PinkyMemoryAction, type PinkyActivity, type PinkyPreferenceChange } from "@palmagent/shared";
import { PinkyNoteSchema } from "@palmagent/shared/requests";
import type { ResourceScope } from "../kernel/resource-scope.js";
import { SqliteMemory } from "../modules/pinky/adapters/outbound/sqlite-memory.js";
import { research } from "../modules/pinky/application/use-cases/research.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";
import { cliBrain } from "./pinky-brain.js";

const index = z.number().int().nonnegative();
const insight = z.strictObject({
  project: index, related: z.array(index).max(2).optional(),
  message: z.string().trim().min(1).max(500).regex(/^[^<>\[\]]+$/).nullable(),
  finding: z.strictObject({
    outcome: index, topic: PinkyNoteSchema.shape.topic, quote: PinkyNoteSchema.shape.text,
    replace: z.array(index).max(48),
  }).nullish(),
});

function hash(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export function createPinkyMemory(directory: string, service: TaskService, source: TaskService,
  resources: ResourceScope, activity: (room: string) => PinkyActivity, state?: NativePinky) {
  const book = state?.memory ?? new SqliteMemory(join(directory, "pinky", "memory.sqlite"));
  resources.defer(() => book.close());
  service.savePinkyMemory = source.savePinkyMemory = ({ note, replace }, receipt, at) =>
    book.apply({ note, replace, receipt, at, source: "chat" });

  function snapshot(room: string) {
    const { projects, history } = service.pinkyReviewContext(room);
    const names = new Map(source.listRepos().map(repo => [repo.id, repo.name]));
    const jobs = activity(room).jobs.filter(job => job.state === "done" && job.outcome === "completed" && job.summary).slice(0, 8);
    const entries = projects.map(({ task }) => ({
      title: taskTitle(task).slice(0, 160), space: names.get(task.repoId) ?? "", status: task.status,
      updated: task.lastActivityAt, pinned: !!task.pinnedAt,
      prs: task.prs?.slice(0, 5).map(({ status, checks }) => ({ status, checks })) ?? [],
    }));
    // Do not let Pinky's own message trigger another review.
    const user = history.filter(line => line.role === "user").at(-1)?.key;
    const digest = hash([room, user, entries, projects.map(p => [p.task.taskId, p.decision]), jobs.map(job => job.id)]);
    return { projects, history, jobs, digest, entries };
  }

  let active: AbortController | undefined;
  async function review(now: number, select = cliBrain) {
    const assistant = book.assistant();
    if (!assistant?.enabled || active) return;
    const settings = book.settings();
    if (settings.next > now) return;
    const profile = service.pinkyResearchProfile(assistant.brain, now);
    if (!profile) return;
    const { projects, history, jobs, digest, entries } = snapshot(profile.room);
    const due = assistant.wake_at !== null && assistant.wake_at <= now;
    if (!projects.length || (!due && settings.digest === digest) || !book.claim(settings.revision, now)) return;
    const input = {
      language: profile.language, history, projects: entries,
      // Read only after claiming the review. Pinky's own messages must never invalidate the digest.
      previousSuggestions: service.pinkyPreviousSuggestions(profile.room, projects),
      outcomes: jobs.map(job => job.summary!.slice(0, 1600)),
      followUp: due ? assistant.reason ?? undefined : undefined,
    };
    const controller = active = new AbortController();
    try {
      const result = await research(select(profile), input, book, now, controller.signal);
      if (controller.signal.aborted || settings.revision !== book.settings().revision ||
        !isDeepStrictEqual(service.pinkyResearchProfile(assistant.brain, now), profile) ||
        snapshot(profile.room).digest !== digest) return;
      if (result.type === "tool_call") {
        const { project, related = [], message, finding } = insight.parse(result.args);
        const indexes = [...new Set([project, ...related])];
        if (indexes.some(i => !projects[i])) return;
        if (finding && entries[project].space && input.outcomes[finding.outcome]?.includes(finding.quote)) {
          book.apply({ at: now, source: "worker", receipt: "worker:" + jobs[finding.outcome].id,
            replace: finding.replace, note: { kind: "knowledge", space: entries[project].space,
              topic: finding.topic, text: finding.quote } });
        }
        const duplicate = message && input.previousSuggestions.some(previous =>
          previous.message === message && previous.projects.length === indexes.length &&
          indexes.every(i => previous.projects.includes(i) && !projects[i].decision && entries[i].updated <= previous.at));
        if (message && !duplicate) service.deliverPinkyInsight(profile.room, due ? hash([digest, assistant.wake_at]) : digest,
          indexes.map(i => projects[i]), message, now);
      }
      book.reviewed(digest, now, result.type === "wait" ? { until: result.until, reason: result.reason.slice(0, 300) } : undefined);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally { active = undefined; }
  }

  function preference() {
    const assistant = book.assistant();
    return { enabled: assistant ? !!assistant.enabled : null };
  }

  let pending: Promise<void> | undefined;
  let wake: (() => void) | undefined;
  resources.onStop(async () => { active?.abort(); await pending; });
  return {
    preference,
    onChange(notify?: () => void) { wake = notify; },
    nextReview(now: number) {
      const assistant = book.assistant();
      if (!assistant?.enabled) return;
      const eligible = service.pinkyReviewAt();
      if (eligible === undefined) return;
      const next = Math.max(eligible, book.settings().next);
      if (next > now) return next;
      if (service.updating) return now + 30_000;
      return assistant.wake_at && assistant.wake_at > now ? assistant.wake_at : undefined;
    },
    configure(change: PinkyPreferenceChange) {
      if (change.type === "enable" && !(change.migrate && book.assistant())) service.openPinkyHome(change.home);
      const previous = book.settings().revision;
      book.configure(change);
      if (book.settings().revision !== previous) { active?.abort(); wake?.(); }
      return preference();
    },
    read: () => book.read(),
    act(input: PinkyMemoryAction) {
      active?.abort();
      book.forget(input.id, Date.now());
      return book.read();
    },
    tick(now: number, select = cliBrain) {
      return pending ??= review(now, select).catch(() => {
        console.error("Pinky could not review project activity");
      }).finally(() => { pending = undefined; });
    },
  };
}
