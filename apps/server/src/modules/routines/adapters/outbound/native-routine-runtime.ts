import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { readFileSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { CreateRoutineRequest, Routine, RoutineRun, UpdateRoutineRequest } from "@palmagent/shared";
import { DaemonStatusSchema, DaemonHostStateSchema } from "@palmagent/shared/daemon";
import { ApplicationError } from "../../../../kernel/errors.js";
import { applicationDirectory, applicationRequest, applicationSocket, privateSocket } from "../../../../platform/ipc/application-runtime.js";
import { daemonRequest } from "../../../../platform/process/daemon-client.js";
import type { AgentDispatch, DispatchSettlement, RoutineAdmission, RoutineRuntime } from "../../application/ports/outbound/routine-runtime.js";

const Status = z.object({ protocol: z.literal(1), version: z.string(), sourceCommit: z.string(), instance: z.string().min(1),
  revision: z.number().int().nonnegative(), agentRoutines: z.literal(1).optional(), taskUsage: z.literal(1).optional(), taskActivityDetails: z.literal(1).optional(), taskTranscript: z.literal(1).optional(), taskTranscriptSteps: z.literal(1).optional(), taskReadHttp: z.literal(1).optional(), routineWriteHttp: z.literal(1).optional(), activeScripts: z.number().int().nonnegative(), stopping: z.boolean() });

export class NativeRoutineRuntime implements RoutineRuntime {
  private expected?: { version: string; sourceCommit: string };
  constructor(private readonly dataDir: string) {}
  async connect(release: string) {
    const manifest = JSON.parse(readFileSync(join(release, "daemon/manifest.json"), "utf8"));
    if (manifest.applicationRuntime !== 1) throw new Error("This release does not include the application runtime");
    this.expected = { version: manifest.version, sourceCommit: manifest.sourceCommit };
    const status = DaemonStatusSchema.parse(await daemonRequest(this.dataDir, { action: "status" }));
    if (status.applicationRuntime !== 1) throw new Error("The daemon must be updated before starting this application runtime");
    const state = DaemonHostStateSchema.parse(await daemonRequest(this.dataDir, { action: "start-application", release }));
    if (!state.alive || !["ready", "pending"].includes(state.lifecycle?.readiness ?? "")) throw new Error("Application startup was not confirmed");
    // A pending owner binds and secures its socket before serving requests.
    // Watch first so readiness cannot race the initial status request.
    return new Promise<Awaited<ReturnType<NativeRoutineRuntime["status"]>>>((resolve, reject) => {
      const watcher = watch(applicationDirectory(this.dataDir), (_, file) => {
        if (!file || file === "application.sock") check();
      });
      let failure: unknown = new Error("Application startup timed out");
      const finish = () => { clearTimeout(deadline); watcher.close(); };
      const deadline = setTimeout(() => { finish(); reject(failure); }, 55_000);
      watcher.once("error", error => { finish(); reject(error); });
      const check = () => {
        void this.status().then(status => { finish(); resolve(status); }, error => { failure = error; });
      };
      check();
    });
  }
  private async call<T>(path: string, method = "GET", input?: unknown): Promise<T> {
    let result: Awaited<ReturnType<typeof applicationRequest>>;
    try { result = await applicationRequest(this.dataDir, path, method, input); }
    catch { throw new ApplicationError("service_unavailable", "Routine scheduler is unavailable; request delivery is unconfirmed"); }
    if (result.status >= 400) {
      const code = result.status === 400 ? "bad_request" : result.status === 404 ? "not_found" : result.status === 409 ? "conflict" : "service_unavailable";
      const message = z.object({ error: z.string() }).safeParse(result.value);
      throw new ApplicationError(code, message.success ? message.data.error : "Routine scheduler is unavailable");
    }
    return result.value as T;
  }
  async status() {
    const status = Status.parse(await this.call("/health"));
    if (status.stopping || this.expected && (status.version !== this.expected.version || status.sourceCommit !== this.expected.sourceCommit)) {
      throw new ApplicationError("service_unavailable", "Application runtime identity changed");
    }
    return status;
  }
  async *changes(signal: AbortSignal) {
    const directory = dirname(applicationSocket(this.dataDir));
    const path = privateSocket(directory, join(directory, "scheduler.sock"));
    const socket = createConnection({ path, signal });
    const lines = createInterface({ input: socket });
    const notification = Status.pick({ instance: true, revision: true, activeScripts: true }).extend({ agent: z.boolean() });
    try {
      for await (const line of lines) yield notification.parse(JSON.parse(line));
    } finally {
      lines.close();
      socket.destroy();
    }
  }
  private path(id: string) { return `/v1/routines/${encodeURIComponent(id)}`; }
  async list() { return (await this.call<{ routines: Routine[] }>("/v1/routines")).routines; }
  async get(id: string) { return (await this.call<{ routine: Routine }>(this.path(id))).routine; }
  async create(input: CreateRoutineRequest) { return (await this.call<{ routine: Routine }>("/v1/routines", "POST", input)).routine; }
  async update(id: string, input: UpdateRoutineRequest) { return (await this.call<{ routine: Routine }>(this.path(id), "PATCH", input)).routine; }
  async remove(id: string) { return (await this.call<{ routine: Routine }>(this.path(id), "DELETE")).routine; }
  run(id: string) { return this.call<RoutineAdmission>(`${this.path(id)}/run`, "POST"); }
  agentTick(startup: boolean) { return this.call<AgentDispatch | null>("/v1/agent-dispatch", "POST", { startup }); }
  nextDispatch() { return this.call<AgentDispatch | null>("/v1/agent-dispatch"); }
  settleDispatch(id: number, receipt: { taskId?: string; note?: string }, includeNext: boolean) {
    return this.call<DispatchSettlement>(`/v1/agent-dispatch/${id}`, "POST", { ...receipt, includeNext });
  }
  async stop(id: string) { return (await this.call<{ routine: Routine }>(`${this.path(id)}/stop`, "POST")).routine; }
  async runs(id: string) { return (await this.call<{ runs: RoutineRun[] }>(`${this.path(id)}/runs`)).runs; }
}
