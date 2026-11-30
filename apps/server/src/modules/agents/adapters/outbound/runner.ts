import { startWithInputFiles } from "./input-files.js";
import { ClaudeSocketRunner } from "./claude-socket.js";
import { CodexRunner } from "./codex.js";
import type { AgentKind } from "@palmagent/shared";
import type { AgentRunner, ProcessBackend } from "../../application/ports/outbound/provider-process.js";
import type { ExecutionRunner } from "../../application/ports/inbound/execution.js";

const runners: Record<Exclude<AgentKind, "antigravity">, AgentRunner> = {
  claude: new ClaudeSocketRunner(),
  codex: new CodexRunner(),
};

export function getRunner(agent: AgentKind): AgentRunner {
  if (agent === "antigravity") throw new Error("Antigravity requires the retained execution host or in-process backend.");
  const r = runners[agent];
  if (!r) throw new Error(`unknown agent: ${agent}`);
  return { agent, start: (args, emit, backend) => startWithInputFiles(r, args, emit, backend) };
}

/** Bind provider protocol handling to its transport at the composition boundary. */
export function bindRunner(agent: AgentKind, backend: ProcessBackend): ExecutionRunner {
  const runner = getRunner(agent);
  return { agent, start: (args, emit) => runner.start(args, emit, backend) };
}
