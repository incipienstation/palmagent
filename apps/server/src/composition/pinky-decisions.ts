import { isClosedTaskStatus, type PinkyAction, type PinkyChoice, type PinkyPrompt } from "@palmagent/shared";
import { ApplicationError } from "../kernel/errors.js";
import type { RawEvent, RunHandle } from "../modules/agents/api.js";
import type { PinkyJobs, Job } from "../modules/pinky/adapters/outbound/sqlite-jobs.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";

function caption(prompt: PinkyPrompt, ko: boolean) {
  switch (prompt.kind) {
    case "question": return prompt.questions.map(q => q.question).join("\n\n");
    case "review": return ko ? "이 작업을 시작해도 될까요?" : "May I start this work?";
    case "permission": return ko ? "계속하려면 권한이 필요해요. 요청을 검토해 주세요." : "I need permission to continue. Please review the request.";
  }
}

const conflict = () => new ApplicationError("conflict", "This request is no longer available. Check Pinky activity.");
export function pinkyDecisions(jobs: PinkyJobs, active: Map<string, RunHandle>, owner: (room: string) => TaskService) {
  const sending = new Set<string>();

  function observe(job: Job, event: RawEvent, seq: number) {
    const id = job.id + ":" + seq;
    if (event.kind === "question") {
      jobs.ask(job.id, event.payload.requestId, { id, kind: "question", questions: event.payload.questions });
    } else if (event.kind === "approval_request") {
      const { requestId, tool, reason, input } = event.payload;
      jobs.ask(job.id, requestId, { id, kind: "permission", tool, reason, details: JSON.stringify(input, null, 2) });
    } else if (event.kind === "status") {
      const status = event.payload as { subtype?: string; requestId?: string };
      if (status?.requestId && ["answer", "input_resolved", "approval_resolved"].includes(status.subtype ?? ""))
        jobs.resolve(job.id, status.requestId);
    }
  }

  function deliver(job: Job) {
    const service = owner(job.room);
    for (const { posted, prompt } of jobs.prompts(job.id)) {
      if (posted) continue;
      const key = service.deliverPinkyDecision(job.room, prompt.id, job.input.brain.requestKey,
        caption(prompt, service.pinkyLanguage() === "ko"));
      if (key) jobs.posted(prompt.id, key);
    }
  }

  function roomService(room: string) {
    const service = owner(room);
    const task = service.getTask(room);
    if (task.origin !== "pinky" || isClosedTaskStatus(task.status)) throw conflict();
    return service;
  }

  async function act(room: string, action: PinkyAction) {
    const service = roomService(room);
    if (service.updating) throw conflict();
    if (action.type === "policy") return jobs.setReview(room, action.review);
    const controlling = action.type === "guide" || action.type === "stop";
    const job = jobs.pending().find(j => j.room === room && j.id === (controlling ? action.id : action.id.split(":")[0]));
    if (!job || job.state === "report" || sending.has(job.id)) throw conflict();
    const handle = active.get(job.id);
    const pending = jobs.prompts(job.id);
    const ko = service.pinkyLanguage() === "ko";
    sending.add(job.id);
    try {
      if (action.type === "stop") {
        if (!handle) throw conflict();
        handle.cancel();
        return;
      }
      if (action.type === "guide") {
        if (!handle?.send || pending.length) throw conflict();
        const receipt = await handle.send(action.text, undefined, action.messageId);
        if (receipt !== "delivered") throw conflict();
        service.recordPinkyResponse(room, job.id + ":" + action.messageId, action.text, job.input.brain.requestKey);
        return;
      }
      const match = pending.find(d => d.prompt.id === action.id);
      if (!match) throw conflict();
      const { prompt, request } = match;
      let text: string;
      let choice: PinkyChoice | undefined;
      if (action.type === "permission" && prompt.kind !== "question") {
        const decision = action.allow ? "approve" : "deny";
        const ok = prompt.kind === "review" ? jobs.decideStart(job.id, action.allow)
          : handle?.confirmApproval ? await handle.confirmApproval(decision, request)
          : handle?.approve(decision, undefined, request);
        if (!ok) throw conflict();
        choice = prompt.kind === "review" ? { kind: "review", allow: action.allow }
          : { kind: "permission", allow: action.allow, turn: prompt.tool === "permissions" };
        text = action.allow ? (ko ? "허용했어요." : "Approved.") : (ko ? "거부했어요." : "Declined.");
      } else if (action.type === "answer" && prompt.kind === "question" && handle) {
        // The caller supplies the choices. Question identities come from the retained request.
        if (action.answers.length > prompt.questions.length) throw conflict();
        const answers = action.answers.map((answer, i) => {
          const q = prompt.questions[i];
          if (!q || !q.multiSelect && answer.selected.length > 1 ||
            answer.selected.some(label => !q.options.some(option => option.label === label))) throw conflict();
          return { ...answer, question: q.question, questionId: q.id };
        });
        text = answers.flatMap(a => [...a.selected, a.notes?.trim()]).filter(Boolean).join("\n");
        if (!answers.length) text = ko ? "질문을 건너뛰었어요." : "Skipped the question.";
        if (!text || !await handle.answer({ requestId: request, answers })) throw conflict();
        const [answer] = answers;
        if (prompt.questions.length === 1 && answer?.selected.length && !answer.notes?.trim())
          choice = { kind: "question", options: prompt.questions[0].options.map(o => o.label), selected: answer.selected };
      } else throw conflict();
      jobs.resolve(job.id, request);
      service.recordPinkyResponse(room, prompt.id, text, match.posted > 0 ? match.posted : undefined, choice);
    } finally { sending.delete(job.id); }
  }

  return { observe, deliver, act, activity(room: string) {
    roomService(room);
    return jobs.activity(room);
  } };
}
