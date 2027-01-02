// A presentation hint only. Never pass tool inputs, paths or results to the room.
export type PinkyOperation = "github" | "git" | "web" | "search" | "read" | "edit" | "terminal" | "test"
  | "image" | "reminder" | "memory" | "status" | "calendar" | "mail" | "report" | "queued";

function commandOperation(value: unknown): PinkyOperation {
  // Only classify the executable, never words in a prompt or an argument.
  const command = (Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "")
    .slice(0, 1024).trim().replace(/^(?:\S*\/)?(?:ba|z)?sh\s+-\w*c\s+['"]?/, "")
    .replace(/^cd\s+[^;&|]+&&\s*/, "");
  const executable = command.split(/\s/, 1)[0].split("/").at(-1);
  switch (executable) {
    case "gh": return "github";
    case "git": return "git";
    case "rg": case "grep": case "find": return "search";
    case "cat": case "head": case "tail": case "ls": return "read";
    case "pytest": case "vitest": case "jest": return "test";
    case "npm": case "pnpm": case "yarn": case "cargo": case "go":
      if (/^\S+\s+(?:run\s+)?test\b/.test(command)) return "test";
  }
  return "terminal";
}

export function pinkyOperation(name: string, command?: unknown): PinkyOperation | undefined {
  const tool = name.toLowerCase().replace(/^mcp__(?:codex_apps__)?/, "");
  if (/^github(?:$|[_./-])/.test(tool)) return "github";
  if (/^(?:google_calendar|calendar)(?:$|[_./-])/.test(tool)) return "calendar";
  if (/^gmail(?:$|[_./-])/.test(tool)) return "mail";
  switch (tool) {
    case "bash": case "shell": case "exec_command": case "command_execution": return commandOperation(command);
    case "websearch": case "web_search": case "webfetch": case "web_fetch": case "web": return "web";
    case "search_messages": case "search_context": case "grep": case "glob": case "search": return "search";
    case "read": case "read_file": case "list_directory": return "read";
    case "edit": case "write": case "multiedit": case "apply_patch": case "file_change": return "edit";
    case "imagegeneration": case "image_gen": case "image_gen__imagegen": return "image";
    case "schedule_reminder": return "reminder";
    case "update_memory": case "remember_reply_language": return "memory";
    case "read_result": case "work_status": return "status";
  }
}

// One instance per run. Retained workers rebuild it by replaying their events.
// When parallel calls finish out of order, show the newest remaining call.
export function pinkyOperations() {
  const active = new Map<string, PinkyOperation>();
  return {
    observe(kind: string, payload: unknown) {
      if (kind === "status" && ["dispatch", "followup", "turn_started"].includes((payload as { subtype?: string })?.subtype ?? "")) active.clear();
      if (kind === "result" || kind === "error") { active.clear(); return; }
      if (kind !== "tool_call" && kind !== "tool_result") return;
      const p = payload as { id?: string; tool_use_id?: string; name?: string; status?: string;
        command?: unknown; traceTitle?: string; input?: { command?: unknown }; item?: { server?: string; tool?: string } } | null;
      const id = p?.tool_use_id || p?.id;
      if (!p || !id) return;
      if (kind === "tool_result" && ["in_progress", "running", "pending"].includes(p.status ?? "")) return;
      active.delete(id);
      if (kind === "tool_result" || ["completed", "failed", "cancelled", "canceled", "interrupted", "success", "succeeded"].includes(p.status ?? "")) return;
      if (typeof p.name !== "string") return;
      const operation = p.name === "mcp_tool_call"
        ? pinkyOperation(p.item?.server ?? "") ?? pinkyOperation(p.item?.tool ?? "")
        : pinkyOperation(p.name, p.command ?? p.input?.command ?? p.traceTitle);
      if (operation) active.set(id, operation);
    },
    current: () => Array.from(active.values()).at(-1),
  };
}
