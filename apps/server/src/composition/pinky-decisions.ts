import { randomUUID } from "node:crypto";
import type { ExecutionCommand } from "@palmagent/shared/executions";
import { isClosedTaskStatus, type PinkyAction, type PinkyChoice, type PinkyPrompt } from "@palmagent/shared";
import { ApplicationError } from "../kernel/errors.js";
import type { RawEvent, RunHandle, RunnerBackend } from "../modules/agents/api.js";
import type { Jobs } from "../modules/pinky/adapters/outbound/native-pinky.js";
import type { Delivery, DeliveryBody, Job } from "../modules/pinky/adapters/outbound/sqlite-jobs.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";

function caption(prompt: PinkyPrompt, ko: boolean) {
  switch (prompt.kind) {
    case "question": return prompt.questions.map(q => q.question).join("\n\n");
    case "review": return ko ? "이 작업을 시작해도 될까요?" : "May I start this work?";
    case "permission": return ko ? "계속하려면 권한이 필요해요. 요청을 검토해 주세요." : "I need permission to continue. Please review the request.";
  }
}

const conflict = () => new ApplicationError("conflict", "This request is no longer available. Check Pinky activity.");
export function pinkyDecisions(jobs: Jobs, active: Map<string, RunHandle>, owner: (room: string) => TaskService,
  backend: RunnerBackend, wake: (delay?: number) => void, signal: AbortSignal) {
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

  // An accepted journal entry is durable. Only its settled adapter receipt
  // permits a chat response. A restart reads that same command before any send.
  async function send(row: Delivery) {
    const { command, job, room, execution, body } = row;
    const { action, request, response } = body;
    const handle = active.get(job);
    const resumed = row.state === "sending" || row.state === "accepted";
    const attempt = row.attempts + (resumed ? 0 : 1);
    const id = command + ":" + attempt;
    const prior = resumed ? backend.workerReceipt?.(execution, id) : undefined;
    const reconcile = (roomActive: boolean, receipt: string | undefined, settled: boolean) => jobs.reconcile?.({
      command, attempt, receipt, roomActive, active: !!handle, durable: !!(backend.workerReceipt && handle?.workerCommand), settled, now: Date.now(),
    });
    let service: TaskService;
    try { service = roomService(room); }
    catch {
      if (jobs.reconcile) reconcile(false, prior, false);
      else jobs.deliveryState(command, resumed ? "unconfirmed" : "failed", resumed ? "uncertain" : "inactive");
      throw conflict();
    }
    const confirm = () => {
      if (response) service.recordPinkyResponse(room, response.key, response.text, response.replyKey, response.choice,
        action.type === "answer" ? action.answers.flatMap(answer => answer.selected) : undefined);
      if (request) jobs.resolve(job, request);
      jobs.deliveryState(command, "confirmed");
    };
    if (jobs.reconcile) {
      const plan = reconcile(true, prior, false);
      if (plan === "confirm") { confirm(); return; }
      if (plan === "wait") return;
      if (plan !== "send" || !handle) throw conflict();
    } else {
      if (prior === "delivered") { confirm(); return; }
      // Once accepted, only inspect the retained receipt. Re-enqueueing here
      // could repeat a provider write if the execution journal was replaced.
      if (prior === "accepted" && handle) {
        jobs.deliveryState(command, "accepted", undefined, Date.now() + 1000);
        return;
      }
      if (prior === "unknown" || prior === "accepted" || (resumed && !prior &&
          (row.state === "accepted" || !backend.workerReceipt || !handle?.workerCommand))) {
        jobs.deliveryState(command, "unconfirmed", "uncertain");
        throw conflict();
      }
      if (!handle || (!prior && !jobs.target(room, action))) {
        jobs.deliveryState(command, "failed", "inactive");
        throw conflict();
      }
      if (!resumed && !jobs.deliveryState(command, "sending")) throw conflict();
    }
    let result: "delivered" | "rejected" | "unknown" = "unknown";
    try {
      let input: ExecutionCommand;
      switch (action.type) {
        case "guide": input = { kind: "send", text: action.text, messageId: action.messageId }; break;
        case "answer": input = { kind: "answer", answer: { requestId: request!, answers: action.answers } }; break;
        case "permission": input = { kind: "approve", requestId: request, decision: action.allow ? "approve" : "deny" }; break;
        case "stop": input = { kind: "cancel" }; break;
      }
      if (prior === "rejected") result = prior;
      else if (handle.workerCommand) result = await handle.workerCommand(id, input, () => jobs.deliveryState(command, "accepted"));
      else if (action.type === "guide") result = await handle.send?.(action.text, undefined, action.messageId) ?? "rejected";
      else if (action.type === "stop") { handle.cancel(); result = "delivered"; }
      else if (action.type === "permission") {
        const decision = action.allow ? "approve" : "deny";
        const ok = handle.confirmApproval ? await handle.confirmApproval(decision, request!) : handle.approve(decision, undefined, request);
        result = ok ? "delivered" : "rejected";
      } else result = await handle.answer({ requestId: request!, answers: action.answers }) ? "delivered" : "rejected";
    } catch { /* An interrupted write must be reconciled against the Inbox. */ }
    if (signal.aborted) return;
    if (jobs.reconcile) {
      const receipt = result === "unknown" ? backend.workerReceipt?.(execution, id) ?? result : result;
      const plan = reconcile(true, receipt, true);
      if (plan === "confirm") { confirm(); return; }
      if (plan === "wait") return;
      throw conflict();
    }
    if (result === "unknown") {
      const receipt = backend.workerReceipt?.(execution, id);
      if (receipt === "accepted") { jobs.deliveryState(command, "accepted", undefined, Date.now() + 1000); return; }
      if (receipt === "delivered") { confirm(); return; }
      if (receipt !== "rejected") {
        jobs.deliveryState(command, "unconfirmed", "uncertain");
        throw conflict();
      }
    }
    if (result === "delivered") { confirm(); return; }
    if (attempt < 3) {
      const delay = 500 * 2 ** (attempt - 1);
      jobs.deliveryState(command, "retry", "rejected", Date.now() + delay);
      wake(delay);
      return;
    }
    jobs.deliveryState(command, "failed", "rejected");
    throw conflict();
  }

  function flush(selected?: string, ready?: Delivery[]) {
    const seen = new Set<string>();
    for (const row of ready ?? jobs.deliveries()) {
      if (seen.has(row.job)) continue;
      seen.add(row.job);
      if ((selected && row.command !== selected) || sending.has(row.job)) continue;
      if (row.due > Date.now()) { wake(row.due - Date.now()); continue; }
      sending.add(row.job);
      let delay = 0;
      const pending = send(row).catch(error => {
        delay = 1000;
        throw error;
      }).finally(() => {
        sending.delete(row.job);
        if (!signal.aborted) wake(delay);
      });
      if (selected) return pending;
      void pending.catch(() => {
        if (!signal.aborted) console.error(JSON.stringify({ event: "worker_delivery_failed", kind: row.kind }));
      });
    }
  }

  async function act(room: string, action: PinkyAction) {
    const service = roomService(room);
    if (service.updating || signal.aborted) throw conflict();
    if (action.type === "policy") return jobs.setReview(room, action.review);
    const job = jobs.target(room, action);
    if (!job) throw conflict();
    const ko = service.pinkyLanguage() === "ko";
    const body: DeliveryBody = { action };
    let key = action.id;
    if (action.type === "guide") {
      key = "guide:" + action.messageId;
      body.response = { key: job.id + ":" + action.messageId, text: action.text, replyKey: job.requestKey };
    } else if (action.type === "stop") key = "stop";
    else {
      const match = job.match;
      if (!match) throw conflict();
      const { prompt, request } = match;
      let text: string;
      let choice: PinkyChoice | undefined;
      if (action.type === "permission" && prompt.kind !== "question") {
        choice = prompt.kind === "review" ? { kind: "review", allow: action.allow }
          : { kind: "permission", allow: action.allow, turn: prompt.tool === "permissions" };
        text = action.allow ? (ko ? "허용했어요." : "Approved.") : (ko ? "거부했어요." : "Declined.");
        if (prompt.kind === "review") {
          if (!jobs.decideStart(job.id, action.allow)) throw conflict();
          service.recordPinkyResponse(room, prompt.id, text, match.posted || undefined, choice);
          return;
        }
      } else if (action.type === "answer" && prompt.kind === "question" && job.answers) {
        const answers = job.answers;
        body.action = { ...action, answers };
        text = answers.flatMap(a => [...a.selected, a.notes?.trim()]).filter(Boolean).join("\n");
        if (!answers.length) text = ko ? "질문을 건너뛰었어요." : "Skipped the question.";
        if (!text) throw conflict();
        const [answer] = answers;
        if (prompt.questions.length === 1 && answer?.selected.length && !answer.notes?.trim())
          choice = { kind: "question", options: prompt.questions[0].options.map(o => o.label), selected: answer.selected };
      } else throw conflict();
      body.request = request;
      body.response = { key: prompt.id, text, replyKey: match.posted > 0 ? match.posted : undefined, choice };
    }
    const command = randomUUID();
    if (!jobs.queueDelivery(job.id, key, command, body)) throw conflict();
    await flush(command);
  }

  return { observe, deliver, act, flush, requireRoom: roomService, activity(room: string) {
    roomService(room);
    return jobs.activity(room);
  } };
}
