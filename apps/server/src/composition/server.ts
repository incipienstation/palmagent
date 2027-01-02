import { openGoGateway } from "../platform/http/go-gateway.js";
import { handoffSocket, openHandoffSocket } from "../platform/http/handoff-socket.js";
import { startTaskAdmission } from "./task-admission.js";
import { config } from "./config.js";
import { retainedWebDirectory } from "../modules/installation/adapters/outbound/retained-assets.js";
import { ViewHost } from "../modules/installation/adapters/outbound/view-host.js";
import { collectNativeMetrics } from "../modules/telemetry/adapters/outbound/native-metrics.js";
import { createTelemetry } from "./telemetry.js";
import { ResourceScope } from "../kernel/resource-scope.js";
import { installTerminalGateway } from "../modules/terminals/adapters/inbound/gateway.js";
import { terminalPlatform } from "../modules/terminals/adapters/outbound/terminal-platform.js";
import { bindUpdateActivity } from "../modules/installation/adapters/outbound/update-activity.js";
import { watch } from "node:fs";
import { readUpdateAccess, updateAccessFile } from "../modules/installation/adapters/outbound/update-access.js";
import { createServer, type Server } from "node:http";
import { dirname } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { isPinkyThreadId, BRANDING } from "@palmagent/shared";
import { createApp } from "./http-app.js";
import { createRuntime } from "./server-runtime.js";
import { startSessionControl } from "./session-control.js";
import { createUpdateSettingsService } from "../modules/installation/adapters/outbound/cli-update-settings.js";
import { createSpaceSettings } from "../modules/spaces/composition.js";
import { createAgentInstallationService } from "../modules/agents/composition.js";
import { acquireRuntimeLock, acquireUpdateLock, UpdateBusyError } from "../platform/filesystem/update-lock.js";
import { userConfigPath } from "../modules/installation/adapters/outbound/user-config.js";
import { ApplicationError } from "../kernel/errors.js";

function closeServer(listener: Server): Promise<void> {
  if (!listener.listening) return Promise.resolve();
  return new Promise((resolve) => {
    const deadline = setTimeout(() => listener.closeAllConnections(), 3000);
    listener.close(() => { clearTimeout(deadline); resolve(); });
  });
}
export async function startServer(options: { build?: { version: string; sourceCommit: string; dirty: boolean }; packageDir?: string; view?: { entry: string; execArgv: string[] } }) {
const { build } = options;
const resources = new ResourceScope();
try {
  const lease = acquireRuntimeLock(dirname(config.dbPath));
  resources.defer(lease);
  const runtime = await createRuntime(lease.fd);
  resources.defer(() => runtime.close());
  const shutdown = new AbortController();
  resources.onStop(() => shutdown.abort());
  const updates = createUpdateSettingsService({
    packageDir: options.packageDir,
    dataDir: runtime.config.dataDir, dbPath: runtime.config.dbPath,
  });
  const updateActivity = bindUpdateActivity(runtime.hub,
    () => Boolean(build && readUpdateAccess(runtime.config.dataDir).pending), () => updates.resume());
  resources.defer(() => updateActivity.close());
  // Native file events deliver results from the independent updater. No status timer.
  const updateWatcher = build ? watch(runtime.config.dataDir, (_event, filename) => {
    if (filename === updateAccessFile || filename === "update-result.json") runtime.hub.emitUpdates();
  }) : undefined;
  resources.defer(() => updateWatcher?.close());
  updateWatcher?.on("error", () => { updateWatcher.close(); });
  const settings = createSpaceSettings(runtime.config.dataDir, runtime.config.repoRoots);
  const agentInstallations = createAgentInstallationService(agent => runtime.service.providerHome(agent), {
    lock: () => {
      try { return acquireUpdateLock(dirname(userConfigPath())); }
      catch (error) { throw new ApplicationError(error instanceof UpdateBusyError ? "conflict" : "service_unavailable", "Another host operation is running, or the update lock is unavailable. Try again after it finishes."); }
    },
  }, runtime.config.dataDir);
  resources.defer(() => agentInstallations.close());
  const requestLoad = { active: 0 };
  const telemetry = createTelemetry("palmagent.web", () => requestLoad.active, build, runtime.config.authEnabled && runtime.config.nodeEnv === "production");
  telemetry.producer.start();
  runtime.service.imageMeasurements = runtime.pinky.service.imageMeasurements = telemetry.producer;
  resources.defer(() => telemetry.producer.close());
  if (process.env.PALMAGENT_DAEMON_DATA) resources.defer(collectNativeMetrics(runtime.config.dataDir, telemetry.preferencePath, telemetry.producer));
  const view = options.view ? new ViewHost({ ...options.view, binary: runtime.apiBinary, staticDir: runtime.config.staticDir,
    previousWeb: options.packageDir && retainedWebDirectory(runtime.config.dataDir, options.packageDir) }) : undefined;
  if (view) { resources.defer(() => view.close()); await view.restart(); }
  const viewControl = view ? {
    status: () => view.status(),
    restart: () => {
      if (runtime.service.updating || shutdown.signal.aborted) throw new ApplicationError("service_unavailable", "Application maintenance is in progress");
      return view.restart();
    },
  } : undefined;
  const admission = process.platform === "linux" && runtime.config.executionRelease
    ? startTaskAdmission(runtime.config.dataDir, runtime.config.dbPath, runtime.service) : undefined;
  if (admission) {
    resources.onStop(() => admission.stop());
    resources.defer(() => admission.close());
  }
  const app = createApp({ ...runtime, admission, settings, build, updates, agentInstallations, shutdown: shutdown.signal,
    telemetry: telemetry.settings, measurements: telemetry.producer, requestLoad, view: viewControl }, view?.proxy());
  const server = createServer(getRequestListener(app.fetch));
  resources.defer(() => closeServer(server));
  const closeTerminals = runtime.taskApi ? () => {} : installTerminalGateway(server, { service: runtime.terminals, auth: runtime.auth, tickets: runtime.terminalTickets,
    transport: terminalPlatform(true).transport, origin: runtime.config.authOrigin, cookieName: runtime.config.cookieName });

  resources.onStop(closeTerminals);
  // Recover retained admissions before either control socket accepts new work.
  runtime.start();
  const local = await startSessionControl(dirname(runtime.config.dbPath), runtime.service, runtime.terminals, runtime.routines, viewControl,
    id => isPinkyThreadId(id) ? runtime.pinky.service : runtime.service);
  resources.defer(() => closeServer(local));
  if (runtime.taskApi) {
    const gateway = await openGoGateway(server, runtime.taskApi, runtime.config, runtime, admission ? handoffSocket(runtime.config.dataDir) : undefined, build?.version);
    resources.defer(gateway.close);
  } else {
    if (admission) resources.defer(await openHandoffSocket(runtime.config.dataDir, server));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ port: runtime.config.port, host: runtime.config.host, reusePort: Boolean(admission) }, () => { server.off("error", reject); resolve(); });
    });
  }
  void updateActivity.wake();
  console.log(`${BRANDING.productName} internal listener on ${runtime.config.host}:${runtime.config.port}  ·  TLS required at the public edge  ·  db=${runtime.config.dbPath}  ·  cap=${runtime.config.concurrency}`);
  return { close: () => resources.close() };
} catch (error) { return resources.fail(error); }
}
