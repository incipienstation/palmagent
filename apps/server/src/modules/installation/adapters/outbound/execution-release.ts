import type { RetainedReleaseOperations } from "../../application/ports/outbound/installation.js";
import { activeTerminal, activeExecution, verifyRetainedTerminal, verifyRetainedExecution } from "../../domain/runtime-retention.js";
import { TERMINAL_PROTOCOL } from "@palmagent/shared/terminals";
import { randomUUID } from "node:crypto";
import { accessSync, constants, statSync, cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import type { InstallConfig } from "./config.js";
import { ensurePrivateDirectory } from "../../../../platform/filesystem/private-files.js";
import { run } from "./sh.js";
import { EXECUTION_PROTOCOL } from "@palmagent/shared/executions";
import { DAEMON_PROTOCOL } from "@palmagent/shared/daemon";
import { daemonBinary } from "./daemon-runtime.js";
import { BundleIdentitySchema, type StandaloneSelection } from "@palmagent/shared/standalone";
import { installedDistribution, stageStandaloneRelease } from "./standalone-release.js";
import { pinNode } from "./retained-node.js";
export { pinNode } from "./retained-node.js";

// Older published cli.js files also acted as launchers. Pin only those child
// invocations when provisioning a retained release or restoring it after failure.
export function legacyCliEnvironment(directory: string): NodeJS.ProcessEnv | undefined {
  return existsSync(join(directory, "cli-launcher.js")) ? undefined : { ...process.env, PALMAGENT_CLI_FORWARDED: "1" };
}

export interface ReleaseContract { executionProtocol: number; productStorage: number; applicationApi: number; terminalProtocol?: number; hostSetup?: number; ingressOwner?: "plugin"; daemonProtocol?: number; routineProtocol?: number; viewControl?: number; updateAdmission?: number; taskStorage?: number }
export function releaseContract(directory: string): ReleaseContract {
  const contract = JSON.parse(readFileSync(join(directory, "runtime-contract.json"), "utf8"));
  if (contract.executionProtocol !== EXECUTION_PROTOCOL || contract.productStorage !== 1 || contract.applicationApi !== 1) throw new Error("Candidate runtime or storage contract is incompatible");
  if (contract.terminalProtocol !== undefined && contract.terminalProtocol !== TERMINAL_PROTOCOL) throw new Error("Candidate terminal protocol is incompatible");
  if (contract.hostSetup !== undefined && contract.hostSetup !== 1) throw new Error("Candidate host setup protocol is incompatible");
  if (contract.routineProtocol !== undefined && (contract.routineProtocol !== 1 || !existsSync(join(directory, "routine-host.js")))) throw new Error("Candidate routine host contract is incompatible or incomplete");
  if (contract.taskStorage !== undefined && (!Number.isSafeInteger(contract.taskStorage) || contract.taskStorage < 1)) throw new Error("Invalid Task storage contract");
  if (contract.updateAdmission !== undefined && ((!Number.isSafeInteger(contract.updateAdmission) || contract.updateAdmission < 1) || contract.taskStorage === undefined || (contract.updateAdmission === 1 && !existsSync(join(directory, "update-gateway.js")))))
    throw new Error("Update admission capability is incompatible or incomplete");
  if (contract.viewControl !== undefined && (contract.viewControl !== 1 || !existsSync(join(directory, "view.js")))) throw new Error("Candidate view control contract is incompatible or incomplete");
  if (contract.daemonProtocol !== undefined) {
    if (contract.daemonProtocol !== DAEMON_PROTOCOL) throw new Error("Candidate daemon protocol is incompatible");
    daemonBinary(directory);
  }
  for (const file of ["cli.js", "server.js", "execution-host.js", "execution-launcher.js"]) {
    if (!existsSync(join(directory, file))) throw new Error("Candidate release is incomplete");
  }
  if (contract.terminalProtocol === TERMINAL_PROTOCOL) {
    for (const file of ["terminal-host.js", "terminal-launcher.js"]) {
      if (!existsSync(join(directory, file))) throw new Error("Candidate terminal runtime is incomplete");
    }
  }
  return contract;
}
/** First activation snapshots the installed global package before any executions
 * reference it. Future updates stage a new tree rather than overwriting this one. */
export function retainInstalledRelease(cfg: InstallConfig): void {
  if (cfg.mode !== "package" || cfg.executionNode || !cfg.pkgDir || !existsSync(join(cfg.pkgDir, "runtime-contract.json"))) return;
  releaseContract(cfg.pkgDir);
  const directory = join(cfg.dataDir, "releases", randomUUID());
  ensurePrivateDirectory(directory);
  if (installedDistribution(cfg) === "standalone") {
    const root = dirname(cfg.pkgDir);
    BundleIdentitySchema.parse(JSON.parse(readFileSync(join(root, "bundle.json"), "utf8")));
    cpSync(root, join(directory, "palmagent"), { recursive: true, dereference: true });
    cfg.pkgDir = join(directory, "palmagent/app");
    cfg.workingDir = cfg.pkgDir;
    cfg.executionNode = pinNode(cfg.dataDir, join(directory, "palmagent/runtime/bin/node"));
    cfg.distribution = "standalone";
    return;
  }
  cpSync(cfg.pkgDir, join(directory, "palmagent"), { recursive: true, dereference: true });
  cfg.pkgDir = join(directory, "palmagent");
  cfg.workingDir = cfg.pkgDir;
  cfg.executionNode = pinNode(cfg.dataDir);
}
export function createReleaseOperations(inventory: import("../../application/ports/outbound/runtime-inventory.js").RuntimeInventory): RetainedReleaseOperations {
async function stageRelease(cfg: InstallConfig, version: string, selection?: StandaloneSelection): Promise<InstallConfig> {
  if (selection) {
    if (selection.version !== version) throw new Error("Standalone selection version differs from the requested release");
    const candidate = await stageStandaloneRelease(cfg, selection);
    releaseContract(candidate.pkgDir!);
    verifyActiveExecutionCompatibility(candidate);
    return candidate;
  }
  if (cfg.distribution === "standalone" || cfg.releaseChannel === "preview") throw new Error("Standalone updates require a pinned artifact selection");
  const directory = join(cfg.dataDir, "releases", randomUUID());
  ensurePrivateDirectory(directory);
  // npm verifies the registry tarball integrity and assembles native dependencies
  // in a new prefix. Never mutate a release referenced by an existing execution.
  // Resolve npm before pinning Node on PATH: otherwise selecting Node may also
  // select a different npm installation (and bypass an operator's wrapper).
  const npm = (process.env.PATH ?? "").split(delimiter).map(directory => resolve(directory, "npm")).find(path => {
    try { accessSync(path, constants.X_OK); return statSync(path).isFile(); } catch { return false; }
  });
  if (!npm) throw new Error("npm is unavailable on the installation PATH");
  const result = run(npm, ["install", "--prefix", directory, "--omit=dev", "--no-audit", "--no-fund", `palmagent@${version}`], { timeout: 20 * 60_000, env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` } });
  if (!result.ok) throw new Error("Could not stage the requested release");
  const pkgDir = join(directory, "node_modules", "palmagent");
  if (JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version !== version) throw new Error("Staged package version differs from the requested release");
  releaseContract(pkgDir);
  const candidate = { ...cfg, pkgDir, workingDir: pkgDir, executionNode: pinNode(cfg.dataDir) };
  verifyActiveExecutionCompatibility(candidate);
  writeFileSync(join(directory, "release.json"), JSON.stringify({ version, package: pkgDir, runtime: candidate.executionNode, contract: releaseContract(pkgDir) }) + "\n", { mode: 0o600 });
  return candidate;
}
function verifyActiveExecutionCompatibility(cfg: InstallConfig): void {
  if (!cfg.executionNode || !cfg.pkgDir) throw new Error("Independent execution is not enabled");
  const contract = releaseContract(cfg.pkgDir);
  if (cfg.supervisor === "palmagentd" && contract.daemonProtocol !== DAEMON_PROTOCOL) throw new Error("Candidate cannot control this daemon installation");
  const routineDirectory = join(cfg.dataDir, "routines");
  if (existsSync(routineDirectory)) {
    for (const record of inventory.routines(routineDirectory)) {
      if (contract.routineProtocol !== record.protocol || !existsSync(record.node) || !existsSync(join(record.release, "routine-host.js"))) {
        throw new Error("Candidate cannot control or recover a retained routine script");
      }
    }
  }
  const terminalDirectory = join(cfg.dataDir, "terminals");
  if (existsSync(terminalDirectory)) {
    const terminals = inventory.terminals(terminalDirectory);
    try {
      for (const record of terminals.list().filter(r => activeTerminal(r.state))) {
        verifyRetainedTerminal({ ...record, artifactsAvailable: existsSync(record.node) && existsSync(join(record.release, "terminal-host.js")) }, contract.terminalProtocol);
      }
    } finally { terminals.close(); }
  }
  const directory = join(cfg.dataDir, "executions");
  if (!existsSync(directory)) return;
  const store = inventory.executions(directory);
  try {
    for (const record of store.list()) {
      verifyRetainedExecution({ ...record, artifactsAvailable: existsSync(record.node) && existsSync(join(record.release, "execution-host.js")) }, contract.executionProtocol);
    }
  } finally { store.close(); }
}

function assertExecutionsFinished(cfg: InstallConfig): void {
  const routineDirectory = join(cfg.dataDir, "routines");
  if (existsSync(routineDirectory) && inventory.routines(routineDirectory).length) throw new Error("Routine scripts must finish and record their results before removing the installation");
  const terminalDirectory = join(cfg.dataDir, "terminals");
  if (existsSync(terminalDirectory)) {
    const terminals = inventory.terminals(terminalDirectory);
    try { if (terminals.list().some(r => activeTerminal(r.state))) throw new Error("Close active terminals before removing the installation"); }
    finally { terminals.close(); }
  }
  const directory = join(cfg.dataDir, "executions");
  if (!cfg.executionNode || !existsSync(directory)) return;
  const store = inventory.executions(directory);
  try {
    if (store.list().some(record => activeExecution(record.state))) {
      throw new Error("Independent executions remain active; let them finish before removing the installation");
    }
  } finally { store.close(); }
}

return { stageRelease, verifyActiveExecutionCompatibility, assertExecutionsFinished };
}
