import type { SessionControl, TaskStatus } from "@palmagent/shared";

// Icons and dots share the same tone. Keep the label or a distinct icon alongside it.
export const statusTone = {
  queued: "text-status-queued",
  running: "text-status-running",
  awaiting_approval: "text-status-approval",
  awaiting_input: "text-status-input",
  idle: "text-status-idle",
  failed: "text-status-failed",
  cancelled: "text-status-cancelled",
  archived: "text-status-archived",
} satisfies Record<TaskStatus, string>;

// This order is shared by status groups and the filter. Keep the saved keys
// independent of the labels, including resumable turns that were interrupted.
export const statusLabels = {
  awaiting_input: "Needs input",
  awaiting_approval: "Needs approval",
  running: "Working",
  queued: "Queued",
  local: "Local shell",
  returning: "Live preview",
  reconnecting: "Reconnecting",
  sync_issue: "Sync issue",
  failed: "Failed",
  stopped: "Stopped",
  idle: "Done",
  cancelled: "Cancelled",
  archived: "Archived",
} satisfies Record<TaskStatus, string> & Record<string, string>;

export type DisplayStatus = keyof typeof statusLabels;
export type TaskFilter = DisplayStatus | "all";
export const statusOrder = Object.keys(statusLabels) as DisplayStatus[];

export function isTaskStatus(key: DisplayStatus) {
  return key !== "local" && key !== "returning" && key !== "reconnecting" && key !== "sync_issue";
}

export function displayStatus({ status, interrupted, sessionControl: control }: {
  status: TaskStatus; interrupted?: boolean; sessionControl?: SessionControl;
}): DisplayStatus {
  if (control?.owner === "shared" && control.connection !== "connected") return "reconnecting";
  if (control?.owner === "local" || control?.owner === "returning") return control.error ? "sync_issue" : control.owner;
  return status === "idle" && interrupted ? "stopped" : status;
}

export function statusLabel(status: TaskStatus, interrupted?: boolean, sessionControl?: SessionControl): string {
  return statusLabels[displayStatus({ status, interrupted, sessionControl })];
}
