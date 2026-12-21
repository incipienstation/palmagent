import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { z } from "zod";
import { taskTitle, type PinkyMemoryAction, type PinkyActivity } from "@palmagent/shared";
import { PinkyNoteSchema } from "@palmagent/shared/requests";
import type { ResourceScope } from "../kernel/resource-scope.js";
import { SqliteMemory } from "../modules/pinky/adapters/outbound/sqlite-memory.js";
import { research } from "../modules/pinky/application/use-cases/research.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";
import { cliBrain } from "./pinky-brain.js";

const index = z.number().int().nonnegative();
const insight = z.strictObject({
  project: index,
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
  resources: ResourceScope, activity: (room: string) => PinkyActivity) {
  const book = new SqliteMemory(join(directory, "pinky", "memory.sqlite"));
  resources.defer(() => book.close());
  service.savePinkyMemory = source.savePinkyMemory = ({ note, replace }, receipt, at) =>
    book.apply({ note, replace, receipt, at, source: "chat" });

  let active: AbortController | undefined;
  async function review(now: number, select = cliBrain) {
    if (active) return;
    const settings = book.settings();
    if (!settings.enabled || !settings.research || settings.next > now) return;
    const profile = service.pinkyResearchProfile(settings.research, now);
    if (!profile) return;
    const projects = source.pinkyProjects().filter(task => task.status === "idle" && now - task.lastActivityAt < 30 * 86_400_000)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 20);
    if (!projects.length) return;
    const names = new Map(source.listRepos().map(repo => [repo.id, repo.name]));
    const jobs = activity(profile.room).jobs.filter(job => job.state === "done" && job.outcome === "completed" && job.summary).slice(0, 8);
    const input = {
      language: profile.language,
      projects: projects.map(task => ({
        title: taskTitle(task).slice(0, 160), space: names.get(task.repoId) ?? "", status: task.status,
        updated: task.lastActivityAt, prs: task.prs?.slice(0, 5).map(pr => pr.status) ?? [],
      })),
      outcomes: jobs.map(job => job.summary!),
    };
    const digest = hash([input.projects, jobs.map(job => job.id)]);
    if (settings.digest === digest || !book.claim(settings.revision, now)) return;
    const controller = active = new AbortController();
    try {
      const result = await research(select(profile), input, book, now, controller.signal);
      if (controller.signal.aborted || settings.revision !== book.settings().revision ||
        !isDeepStrictEqual(service.pinkyResearchProfile(settings.research, now), profile)) return;
      if (result) {
        const { project, message, finding } = insight.parse(result);
        const task = projects[project];
        if (!task || !source.pinkyProjects().some(current => current.taskId === task.taskId &&
            current.lastActivityAt === input.projects[project].updated && current.status === "idle")) return;
        if (finding && input.projects[project].space && input.outcomes[finding.outcome]?.includes(finding.quote)) {
          book.apply({ at: now, source: "worker", receipt: "worker:" + jobs[finding.outcome].id,
            replace: finding.replace, note: { kind: "knowledge", space: input.projects[project].space,
              topic: finding.topic, text: finding.quote } });
        }
        if (message) service.deliverPinkyInsight(profile.room, digest, task.taskId, message, now);
      }
      book.reviewed(digest);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally { active = undefined; }
  }

  let pending: Promise<void> | undefined;
  resources.onStop(async () => { active?.abort(); await pending; });
  return {
    read: () => book.read(),
    act(input: PinkyMemoryAction) {
      active?.abort();
      if (input.type === "memory") book.enable(input.enabled, Date.now());
      else if (input.type === "forget") book.forget(input.id, Date.now());
      else book.research(input.brain);
      return book.read();
    },
    tick(now: number, select = cliBrain) {
      return pending ??= review(now, select).catch(() => {
        console.error("Pinky could not review project activity");
      }).finally(() => { pending = undefined; });
    },
  };
}
