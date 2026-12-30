import { ApplicationError } from "../../../../kernel/errors.js";
import type { PinkyReminder } from "@palmagent/shared";
import type { PinkyThreadStore } from "../../application/ports/outbound/persistence.js";

export function pinkyThreadStore(send: (body: object) => unknown): PinkyThreadStore {
  function request<T>(action: string, taskId?: string, args?: object): T {
    const result = send({ action, taskId, ...args });
    if (result && typeof result === "object" && "conflict" in result && typeof result.conflict === "string") {
      throw new ApplicationError("conflict", result.conflict);
    }
    return (result ?? undefined) as T;
  }
  return {
    rememberedReplyLanguage: () => request("replyLanguage"),
    rememberReplyLanguage: (language, ts, room, key) => request("remember", room, { language, ts, key }),
    getPinkyLanguage: () => request("language"),
    setPinkyLanguage: (language, onlyIfUnset) => request("setLanguage", undefined, { language, onlyIfUnset }),
    savePinkyBinding: (task, expectedAccount) => request("binding", task.taskId, {
      expectedAccount, agent: task.agent, control: JSON.stringify(task.sessionControl), model: task.model,
      effort: task.effort, permission: task.permission, now: task.updatedAt,
    }),
    pinkyReminderState(id) {
      const reminders = request<PinkyReminder[]>("reminders", id);
      return { pinkyReminderAt: reminders.find(r => !r.replyTo)?.at, pinkyReminders: reminders.length ? reminders : undefined };
    },
    setPinkyReminder: (id, at, endpoint, replyTo, text) => request("set", id, { at, endpoint, replyTo, text }),
    nextPinkyReminder: () => request<number | undefined>("next") ?? null,
    duePinkyReminders: now => request("due", undefined, { now }),
    acknowledgePinkyReminder: (id, at, key) => request("ack", id, { at, key }),
    registerPinkyToolRequest: (id, run, key, device) => request("register", id, { run, key, timeZone: device?.timeZone, endpoint: device?.endpoint }),
    pinkyRunSourceKey: (id, run) => request("runSource", id, { run }),
    pinkyToolRequest: (id, run, key) => request("request", id, { run, key }),
    recordPinkySchedule: (id, run, key, at, topic) => request("scheduled", id, { run, key, at, topic }),
    pinkyUserMessageKey: (id, message) => request("message", id, { message }),
  };
}
