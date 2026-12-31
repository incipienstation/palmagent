import { readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import type { AgentKind, DispatchSessionRequest } from "@palmagent/shared";
import { TerminalId } from "@palmagent/shared/terminals";
import { localSessionRequest, localTerminalDestination } from "./session-control.js";

export function findAgentParent(agent: AgentKind, initial = process.ppid): number {
  let pid = initial;
  for (let depth = 0; pid > 1 && depth < 32; depth++) {
    const args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
    if (args.slice(0, 2).some((arg) => basename(arg) === agent || basename(arg) === `${agent}.js`)) return pid;
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    pid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
  }
  throw new Error("Run dispatch from the active agent session, or supply its --wait-pid explicitly");
}

const sessionHelp = `Usage:
  palmagent session dispatch [--full-sync] [--wait-pid PID] [--data-dir PATH]
  palmagent dispatch [--full-sync] [--wait-pid PID] [--data-dir PATH]
  palmagent session attach-image --file PATH
  palmagent session output-dir [--ensure]

Each command accepts [--agent claude|codex] [--session-id ID] [--cwd PATH].
Use --full-sync to recheck all recorded import ranges for missing events.
Dispatch recognizes PALMAGENT_TERMINAL_ID in a managed Claude terminal.
The current agent is inferred when exactly one provider exposes its session ID.

Use the session's original working directory. output-dir prints its absolute preview directory.
Pass --ensure to create the directory if needed.
Image delivery prints a Markdown image link for the task response.`;

function resolveSession(requestedAgent: string | undefined, requestedId: string | undefined, cwd: string | undefined,
  currentOnly: boolean): Omit<DispatchSessionRequest, "waitPid"> {
  let agent = requestedAgent;
  if (agent === undefined) {
    const codex = Boolean(process.env.CODEX_THREAD_ID), claude = Boolean(process.env.CLAUDE_SESSION_ID);
    if (codex === claude) throw new Error(codex
      ? "Both sessions are present. Pass --agent claude or --agent codex."
      : "No session identity is available. Pass --agent and --session-id.");
    agent = codex ? "codex" : "claude";
  }
  if (agent !== "claude" && agent !== "codex") throw new Error("--agent must be claude or codex");
  const activeSession = agent === "codex" ? process.env.CODEX_THREAD_ID : process.env.CLAUDE_SESSION_ID;
  const sessionId = requestedId ?? activeSession;
  if (currentOnly && activeSession && sessionId !== activeSession) throw new Error("Use the current native session for image delivery and previews");
  if (!sessionId) throw new Error("--session-id is required when the CLI does not expose its session identity");
  const home = agent === "claude" ? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude") : process.env.CODEX_HOME ?? join(homedir(), ".codex");
  return { agent, sessionId, cwd: resolve(cwd ?? process.cwd()), home: resolve(home) };
}

export async function sessionCommand(argv: string[], environment: {
  resolveDataDir(path?: string): string;
  loadConfig(options: { dataDir: string; requireInstalled?: boolean }): { dbPath: string };
  sessionOutputDirectory(session: Omit<DispatchSessionRequest, "waitPid">, ensure: boolean): Promise<string>;
  stageImageFile(session: Omit<DispatchSessionRequest, "waitPid">, path: string): { path: string };
}): Promise<void> {
  const { resolveDataDir, loadConfig } = environment;
  const [command, ...args] = argv;
  if (command === "--help" || command === "-h" || args.includes("--help") || args.includes("-h")) { console.log(sessionHelp); return; }
  if (command !== "dispatch" && command !== "attach-image" && command !== "output-dir") throw new Error(sessionHelp);
  const { values } = parseArgs({ args, strict: true, options: {
    agent: { type: "string" }, "session-id": { type: "string" }, cwd: { type: "string" },
    "full-sync": { type: "boolean" }, "wait-pid": { type: "string" }, "data-dir": { type: "string" },
    file: { type: "string" }, ensure: { type: "boolean" },
  } });
  if (command !== "dispatch" && (values["full-sync"] || values["wait-pid"] !== undefined || values["data-dir"] !== undefined)) throw new Error(sessionHelp);
  if (command !== "attach-image" && values.file !== undefined) throw new Error(sessionHelp);
  if (command !== "output-dir" && values.ensure !== undefined) throw new Error(sessionHelp);
  if (command !== "dispatch") {
    const session = resolveSession(values.agent, values["session-id"], values.cwd, true);
    if (command === "output-dir") {
      console.log(await environment.sessionOutputDirectory(session, values.ensure === true));
    } else {
      if (!values.file) throw new Error(sessionHelp);
      const staged = environment.stageImageFile(session, resolve(values.file));
      console.log(`![Delivered image](sandbox:${staged.path})`);
    }
    return;
  }
  const dataDir = resolveDataDir(values["data-dir"]);
  const socketDir = !values["data-dir"] && process.env.PALMAGENT_SESSION_SOCKET_DIR
    ? resolve(process.env.PALMAGENT_SESSION_SOCKET_DIR) : dirname(loadConfig({ dataDir }).dbPath);
  const terminalId = TerminalId.safeParse(process.env.PALMAGENT_TERMINAL_ID);
  const currentClaude = values.agent === "claude" || (values.agent === undefined && !process.env.CODEX_THREAD_ID);
  if (terminalId.success && currentClaude && values["wait-pid"] === undefined &&
      (values["session-id"] === undefined || values["session-id"] === process.env.CLAUDE_SESSION_ID)) {
    const { terminal } = await localTerminalDestination(socketDir, terminalId.data);
    if (terminal) {
      if (values["full-sync"]) throw new Error("Full synchronization requires a native session. This terminal is managed directly.");
      const target = terminal.taskId ? `Task ${terminal.taskId}` : `Space ${terminal.repoId}`;
      console.log(`Open Terminals in ${target} and select ${JSON.stringify(terminal.title)} (${terminal.id}). Choose Type here to continue the same Claude session.`);
      return;
    }
  }
  const session = resolveSession(values.agent, values["session-id"], values.cwd, false);
  const waitPid = values["wait-pid"] ? Number(values["wait-pid"]) : findAgentParent(session.agent);
  const { task } = await localSessionRequest(socketDir, { ...session, waitPid, fullSync: values["full-sync"] }).catch(error => {
    throw new Error(`Session dispatch failed. Connection and synchronization are unconfirmed. ${error instanceof Error ? error.message : String(error)}`);
  });
  const control = task.sessionControl;
  if (values["full-sync"] && (control?.error || control?.recheck)) throw new Error("Full synchronization failed. " + (control.error ?? "Verification still pending."));
  if (control?.owner === "shared" && control.connection === "connected" && !control.error) {
    console.log(`Session connected as ${task.taskId}. Continue in Palmagent or this terminal; both use the same Codex session. You can leave the CLI open.`);
  } else if (control?.owner === "shared") {
    console.log(`Session reconnecting as ${task.taskId}. Palmagent is reconnecting to the existing Codex session. Keep this CLI open; browser input will resume after the connection is restored.`);
    if (control.error) console.log(control.error);
  } else if (control?.owner === "returning") {
    console.log(`Session queued as ${task.taskId}. Live connection is unavailable. Only saved messages can be previewed while synchronization is pending. Follow-up requires the local writer to exit and synchronization to complete.`);
    if (control.error) console.log(`Connection error: ${control.error}`);
  } else {
    throw new Error(`Session dispatch failed. Task ${task.taskId} exists, but synchronization was not confirmed.`);
  }
}
