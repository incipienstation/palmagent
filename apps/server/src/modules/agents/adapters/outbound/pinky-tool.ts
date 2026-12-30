import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { StartArgs } from "../../domain/execution.js";

export function pinkyToolProcess(args: StartArgs) {
  if (!args.pinkyTool) return;
  const packaged = fileURLToPath(new URL("./pinky-agent.js", import.meta.url));
  const entry = existsSync(packaged) ? [packaged] : ["--import", createRequire(import.meta.url).resolve("tsx"),
    fileURLToPath(new URL("../../../../bootstrap/pinky-agent.ts", import.meta.url))];
  const { directory, runId, journalDirectory, journalBinary } = args.pinkyTool;
  const journal = journalDirectory ? [journalDirectory, ...(journalBinary ? [journalBinary] : [])] : [];
  return { command: process.execPath, args: [...entry, directory, args.taskId, runId, ...journal] };
}

export function pinkyAcpServers(args: StartArgs) {
  const tool = pinkyToolProcess(args);
  return tool ? [{ name: "pinky", ...tool, env: [] }] : [];
}
