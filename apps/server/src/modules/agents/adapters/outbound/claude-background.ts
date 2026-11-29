import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk/core";

/** A CLI process can emit several results. A root background task keeps it alive
 * through both its execution and the model turn answering its notification. */
export class ClaudeBackgroundWork {
  private live = new Set<string>();
  private awaitingResult = new Set<string>();
  private notifications = new Set<string>();
  private hasSnapshot = false;
  private afterResult = false;
  private replying = false;
  private finish?: () => void;
  private timeout?: NodeJS.Timeout;

  get pending() {
    return this.live.size > 0 || this.replying || this.notifications.size > 0 || this.awaitingResult.size > 0;
  }

  /** Returns true when a new turn starts after the previous result. */
  observe(message: SDKMessage): boolean {
    let turnStarted = false;
    if (message.type === "system" && message.subtype === "background_tasks_changed") {
      this.hasSnapshot = true;
      const live = new Set<string>();
      for (const task of message.tasks) {
        if (task.ambient || task.parent_task_id) continue;
        const key = task.run_id ?? task.task_id;
        live.add(key);
        if (!this.live.has(key)) this.awaitingResult.add(key);
      }
      this.live = live;
    } else if (!this.hasSnapshot && message.type === "system" && message.subtype === "task_started" &&
        message.is_backgrounded && !message.ambient && !message.skip_transcript) {
      const key = message.run_id ?? message.task_id;
      this.live.add(key);
      this.awaitingResult.add(key);
    } else if (message.type === "system" && message.subtype === "task_notification") {
      const key = message.run_id ?? message.task_id;
      if (!this.hasSnapshot) this.live.delete(key);
      if (message.status === "stopped" || message.skip_transcript || message.ambient) {
        this.awaitingResult.delete(key);
        this.notifications.delete(key);
      } else if (this.awaitingResult.has(key)) {
        this.notifications.add(key);
      }
    } else if (message.type === "system" && message.subtype === "session_state_changed" && message.state === "idle") {
      this.replying = false;
    } else if ((message.type === "system" && message.subtype === "session_state_changed") ||
        (message.type === "stream_event" && message.event?.type === "message_start" && !message.parent_tool_use_id) ||
        (message.type === "user" && message.origin?.kind === "task-notification" && !message.parent_tool_use_id)) {
      // The SDK can stream a reply without forwarding a session-state transition.
      if (this.afterResult && !this.replying) {
        this.replying = true;
        this.afterResult = false;
        turnStarted = true;
      }
    } else if (message.type === "result") {
      this.afterResult = message.num_turns !== 0;
      const origin = message.origin;
      const held = this.pending;
      if ((origin?.kind === "task-notification" && !origin.subkind) || (!origin && this.notifications.size > 0)) {
        // Older CLIs omit runId. Their unstamped results follow delivery order.
        const key = (origin?.kind === "task-notification" ? origin.runId : undefined) ?? this.notifications.values().next().value;
        if (key) {
          this.awaitingResult.delete(key);
          this.notifications.delete(key);
        }
      }
      // Batched notifications yield empty results before the shared answer.
      this.replying = message.num_turns === 0 && held;
    } else return false;
    this.check();
    return turnStarted;
  }

  whenDone(finish: () => void) {
    this.finish = finish;
    this.check();
  }

  cancelWait() {
    this.finish = undefined;
    clearTimeout(this.timeout);
    this.timeout = undefined;
  }

  private check() {
    if (!this.finish) return;
    if (this.live.size || this.replying || this.notifications.size) {
      clearTimeout(this.timeout);
      this.timeout = undefined;
      return;
    }
    const finish = this.finish;
    if (this.awaitingResult.size) {
      // A removed task may have no model delivery (e.g. cancellation). Allow
      // its out-of-order notification/wakeup to arrive, then release a quiet
      // process. A confirmed delivery or a running job/turn has no time limit.
      this.timeout ??= setTimeout(() => {
        this.awaitingResult.clear();
        this.notifications.clear();
        this.cancelWait();
        finish();
      }, 30_000);
      this.timeout.unref();
      return;
    }
    this.cancelWait();
    finish();
  }
}
