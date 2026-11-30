import { HOST_ARTIFACTS } from "../../../../platform/process/host-artifacts.js";
// Preflight (before install) + doctor (diagnose a running instance) checks.
// Each returns structured results; the CLI prints them and the plugin layer can
// reason over a fault. Runtime systemd calls are best-effort and
// degrade gracefully when a tool is absent.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { BRANDING, AGENT_CLI_COMPATIBILITY, compatibleAgentCli } from "@palmagent/shared";
import type { InstallConfig } from "./config.js";
import { connectionInfo } from "./connection.js";
import { runnerUnitName, webUnitName } from "./units.js";
import { log, run, which } from "./sh.js";
import { daemonStatus } from "./daemon-runtime.js";
import { daemonServiceName, lingerEnabled, userSystemctl } from "./user-service.js";

import type { Level, Check } from "../../domain/installation-observations.js";
export type { Level, Check } from "../../domain/installation-observations.js";

function unitActive(name: string): boolean {
  return run("systemctl", ["is-active", "--quiet", name]).ok;
}

/** Ask each CLI to validate its own stored authentication state. This is more
 * meaningful than checking whether a credential file or directory merely
 * exists, and it never prints the CLI's potentially sensitive output. */
function authStatus(
  tool: "claude" | "codex",
  claudeConfigDir?: string,
): boolean {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  if (tool === "claude" && claudeConfigDir)
    env.CLAUDE_CONFIG_DIR = claudeConfigDir;
  const args = tool === "claude" ? ["auth", "status"] : ["login", "status"];
  return run(tool, args, { env, timeout: 10_000 }).ok;
}

function checkAgents(claudeConfigDir?: string): Check[] {
  const checks: Check[] = [];
  let authenticated = 0;
  for (const tool of ["claude", "codex"] as const) {
    const path = which(tool);
    if (!path) {
      checks.push({
        name: tool,
        level: "warn",
        detail: "not installed",
        fix: `install and sign in to the ${tool} CLI to enable this provider`,
      });
      continue;
    }
    checks.push({ name: tool, level: "ok", detail: path });
    const reported = run(tool, ["--version"], { timeout: 10_000 });
    const version = reported.stdout.match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?\b/)?.[0] ?? "unknown";
    checks.push({ name: `${tool} compatibility`, level: compatibleAgentCli(tool, version) ? "ok" : "warn",
      detail: `${version}; adapter range ${AGENT_CLI_COMPATIBILITY[tool].range}` });
    const ok = authStatus(
      tool,
      tool === "claude" ? claudeConfigDir : undefined,
    );
    if (ok) authenticated++;
    checks.push(
      ok
        ? {
            name: `${tool} auth`,
            level: "ok",
            detail: "CLI reports authenticated",
          }
        : {
            name: `${tool} auth`,
            level: "warn",
            detail: "CLI authentication status failed",
            fix: `run \`${tool}\` interactively and sign in again`,
          },
    );
  }
  const agy = which("agy");
  if (agy) {
    const version = run(agy, ["--version"], { timeout: 10_000 }).stdout.trim();
    checks.push({ name: "antigravity compatibility", level: compatibleAgentCli("antigravity", version) ? "ok" : "warn",
      detail: `${version}; adapter range ${AGENT_CLI_COMPATIBILITY.antigravity.range}` });
    if (!authenticated) checks.push({ name: "antigravity auth", level: "warn",
      detail: "Antigravity checks sign-in when opening a Task session", fix: "run agy interactively to sign in" });
  }
  if (authenticated === 0 && !agy) {
    checks.push({
      name: "agent provider",
      level: "fail",
      detail: "no authenticated CLI is available",
      fix: "sign in to at least one installed provider CLI",
    });
  }
  return checks;
}

// ----------------------------------------------------------------- preflight
export function preflight(): Check[] {
  const checks: Check[] = [];
  const need = (tool: string, fix: string): void => {
    const p = which(tool);
    checks.push(
      p
        ? { name: tool, level: "ok", detail: p }
        : { name: tool, level: "fail", detail: "not found on PATH", fix },
    );
  };

  checks.push(
    process.platform === "linux"
      ? { name: "os", level: "ok", detail: "linux" }
      : {
          name: "os",
          level: "fail",
          detail: `${process.platform} (Linux + systemd required)`,
        },
  );
  need("systemctl", "this tool requires a systemd Linux host");
  checks.push({ name: "node", level: Number(process.versions.node.split(".")[0]) >= 22 ? "ok" : "fail",
    detail: `${process.versions.node} (${process.execPath})` });
  need("git", "install git");
  checks.push(...checkAgents());

  return checks;
}

// ------------------------------------------------------------------- doctor
export async function doctor(cfg: InstallConfig, verifyActiveExecutionCompatibility: (cfg: InstallConfig) => void): Promise<Check[]> {
  const checks: Check[] = [];
  const web = webUnitName();
  const runner = runnerUnitName();

  // services
  if (cfg.supervisor === "palmagentd") {
    if (cfg.daemonScope === "user") {
      const unit = daemonServiceName(cfg);
      try {
        checks.push({ name: "user lingering", level: lingerEnabled(cfg) ? "ok" : "fail",
          detail: "required for startup before login and after logout", fix: "run palmagent setup to verify and enable user lingering" });
        const active = userSystemctl(["is-active", "--quiet", unit]).ok;
        const enabled = userSystemctl(["is-enabled", "--quiet", unit]).ok;
        checks.push({ name: "user service", level: active && enabled ? "ok" : "fail", detail: `${unit}; active=${active}; enabled=${enabled}`,
          fix: `systemctl --user status ${unit}; journalctl --user -u ${unit}` });
      } catch (error) { checks.push({ name: "user service", level: "fail", detail: error instanceof Error ? error.message : "User manager unavailable" }); }
    }
    try {
      const status = await daemonStatus(cfg);
      const lifecycle = status.web?.lifecycle;
      const healthy = status.web?.alive && (!lifecycle || lifecycle.supervision === "guarded" && ["ready", "running"].includes(lifecycle.phase));
      checks.push({ name: "palmagentd", level: status.isolation === "cgroup" && healthy ? "ok" : "fail",
        detail: `version ${status.version}; ${status.isolation} isolation; web ${lifecycle?.phase ?? "readiness unknown"}` });
      if (status.applicationRequired) {
        const application = status.application;
        const ready = application?.alive && application.lifecycle?.supervision === "guarded" && application.lifecycle.readiness === "ready";
        checks.push({ name: "application runtime", level: ready ? "ok" : "fail",
          detail: `script scheduler ${application?.lifecycle?.phase ?? "not started"}`,
          fix: "inspect palmagent daemon status and private application host logs" });
      }
      if (status.inventory) {
        const inventory = status.inventory;
        checks.push({ name: "daemon hosts", level: inventory.checkedAt === null || inventory.orphaned || inventory.unconfirmed || inventory.inspectionErrors ? "warn" : "ok",
          detail: `${inventory.hosts} hosts; ${inventory.orphaned} orphaned; ${inventory.unconfirmed} unconfirmed; ${inventory.inspectionErrors} inspection errors${inventory.checkedAt === null ? "; initial scan pending" : ""}`,
          fix: "inspect palmagent daemon hosts and private host logs; never replay an uncertain invocation" });
        if (inventory.overBudget) checks.push({ name: "daemon logs", level: "warn",
          detail: "retained logs exceed the cleanup target; active or uncertain hosts are protected" });
      }
      if (status.recovery?.consecutiveFailures) checks.push({ name: "web recovery", level: "warn",
        detail: `${status.recovery.consecutiveFailures} consecutive failures; ${status.recovery.reason ?? "unknown"}; retry deadline ${status.recovery.nextAttemptAt}` });
    } catch { checks.push({ name: "palmagentd", level: "fail", detail: "daemon control endpoint unavailable", fix: "inspect palmagent daemon status and the bootstrap journal" }); }
  } else checks.push(
    unitActive(web)
      ? { name: `unit ${web}`, level: "ok", detail: "active" }
      : {
          name: `unit ${web}`,
          level: "fail",
          detail: "not active",
          fix: `sudo systemctl status ${web}; journalctl -u ${web} -n 50`,
        },
  );
  if (cfg.executionNode) {
    try {
      verifyActiveExecutionCompatibility(cfg);
      if (!cfg.supervisor) {
        const probeId = "00000000-0000-4000-8000-000000000000";
        const loaded = run("systemctl", ["show", HOST_ARTIFACTS.execution.unitName(probeId), "--property=LoadState", "--value"]);
        if (!loaded.ok || loaded.stdout.trim() !== "loaded") throw new Error("Execution service template is unavailable");
      }
      checks.push({ name: "independent executions", level: "ok", detail: "retained artifacts and execution contract verified" });
    } catch (error) {
      checks.push({ name: "independent executions", level: "fail", detail: error instanceof Error ? error.message : "Execution verification failed" });
    }
  } else {
    checks.push(
      unitActive(runner)
        ? { name: `unit ${runner}`, level: "ok", detail: "active" }
        : {
            name: `unit ${runner}`,
            level: "fail",
            detail: "not active",
            fix: `sudo systemctl status ${runner}; journalctl -u ${runner} -n 50`,
          },
    );

    // runner socket
    checks.push(
      existsSync(cfg.runnerSocket)
        ? { name: "runner socket", level: "ok", detail: cfg.runnerSocket }
        : {
            name: "runner socket",
            level: "warn",
            detail: `${cfg.runnerSocket} missing (configured web startup will fail)`,
          },
    );
  }

  // Agent providers: one valid login is sufficient; unavailable providers stay visible.
  checks.push(...checkAgents(cfg.claudeConfigDir));

  const health = run("curl", ["--max-time", "5", "--noproxy", "*", "-fsS", `${connectionInfo(cfg).upstream}/api/health`]);
  let healthy = false;
  try { healthy = health.ok && JSON.parse(health.stdout).ok === true; } catch { /* Report a failed local probe. */ }
  checks.push(healthy
    ? { name: "local HTTP", level: "ok", detail: "application health endpoint responded" }
    : { name: "local HTTP", level: "fail", detail: "application health endpoint unavailable or invalid", fix: `inspect journalctl -u ${web} -n 50` });

  // sqlite db
  if (existsSync(cfg.dbPath) && statSync(cfg.dbPath).size > 0) {
    checks.push({ name: "database", level: "ok", detail: cfg.dbPath });
  } else {
    checks.push({
      name: "database",
      level: "warn",
      detail: `${cfg.dbPath} missing/empty (created on first boot)`,
    });
  }

  // VAPID keys (push) — must never be regenerated once present
  const vapid = join(cfg.dataDir, "vapid.json");
  checks.push(
    existsSync(vapid)
      ? {
          name: "VAPID keys",
          level: "ok",
          detail: `${vapid} (never delete — orphans push subscribers)`,
        }
      : {
          name: "VAPID keys",
          level: "warn",
          detail: "not yet generated (created on first boot)",
        },
  );

  // loopback bind
  const ss = run("bash", [
    "-lc",
    `ss -ltn 2>/dev/null | grep -E ':${cfg.port}\\b' || true`,
  ]);
  if (ss.stdout.trim()) {
    const loopback =
      /127(?:\.\d{1,3}){3}/.test(ss.stdout) || ss.stdout.includes("[::1]");
    checks.push(
      loopback
        ? { name: "port bind", level: "ok", detail: `:${cfg.port} on loopback` }
        : {
            name: "port bind",
            level: "warn",
            detail: `:${cfg.port} not bound to loopback — public HTTPS must terminate at the host ingress`,
          },
    );
  } else {
    checks.push({
      name: "port bind",
      level: "warn",
      detail: `nothing listening on :${cfg.port}`,
    });
  }

  // PWA static
  const web404 =
    cfg.mode === "package" && cfg.pkgDir
      ? join(cfg.pkgDir, "web", "index.html")
      : undefined;
  if (web404) {
    checks.push(
      existsSync(web404)
        ? { name: "PWA dist", level: "ok", detail: "present" }
        : {
            name: "PWA dist",
            level: "fail",
            detail: "bundled web/ missing",
            fix: "reinstall the package",
          },
    );
  }

  // disk
  const df = run("bash", [
    "-lc",
    `df -Pk ${cfg.dataDir} 2>/dev/null | tail -1 | awk '{print $4}'`,
  ]);
  const freeKb = Number(df.stdout.trim());
  if (freeKb) {
    const gb = (freeKb / 1024 / 1024).toFixed(1);
    checks.push(
      freeKb > 1024 * 1024
        ? { name: "disk", level: "ok", detail: `${gb}G free` }
        : {
            name: "disk",
            level: "warn",
            detail: `${gb}G free — low`,
            fix: "free up disk",
          },
    );
  }

  return checks;
}

// ------------------------------------------------------------------- printer
/** Print a check list; return process exit code (0 ok, 1 if any fail). */
export function printChecks(title: string, checks: Check[]): number {
  log.step(title);
  let failed = 0;
  let warned = 0;
  for (const c of checks) {
    const line = `${c.name.padEnd(22)} ${c.detail}`;
    if (c.level === "ok") log.ok(line);
    else if (c.level === "warn") {
      warned++;
      log.warn(`${line}${c.fix ? `  → ${c.fix}` : ""}`);
    } else {
      failed++;
      log.err(`${line}${c.fix ? `  → ${c.fix}` : ""}`);
    }
  }
  log.plain("");
  if (failed)
    log.err(
      `${failed} failed, ${warned} warning(s) — ${BRANDING.productName} is not healthy.`,
    );
  else if (warned) log.warn(`${warned} warning(s), 0 failures.`);
  else log.ok("all checks passed.");
  return failed ? 1 : 0;
}
