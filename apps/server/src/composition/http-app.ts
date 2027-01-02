import { isPinkyThreadId, PINKY_WORKSPACE_ID } from "@palmagent/shared";
import { telemetryRoutes } from "../modules/telemetry/adapters/inbound/http.js";
import { requestMeasurements } from "../platform/http/performance.js";
import { SpaceDiscoveryService } from "../modules/spaces/application/use-cases/space-discovery.js";
import { localSpaceDiscovery } from "../modules/spaces/adapters/outbound/local-discovery.js";
import { HOST_INGRESS_REQUIREMENTS } from "@palmagent/shared";
import { voiceRoutes } from "../modules/agents/adapters/inbound/voice-http.js";
import { terminalRoutes } from "../modules/terminals/adapters/inbound/http.js";
import { Hono } from "hono";
import { parseAccept } from "hono/utils/accept";
import { authBudget } from "../platform/http/auth-budget.js";
import { bodyLimit } from "hono/body-limit";
import { ModelCatalogQuerySchema, PinkyActionSchema, PinkyMemoryActionSchema, PinkyPreferenceChangeSchema, PinkySearchSchema, PinkyHomeSchema, PinkyLanguageSettingsSchema, StreamQuerySchema } from "@palmagent/shared/requests";
import { jsonBody, query } from "../platform/http/input.js";
import { securityHeaders, versionHeader, authenticate, requireCurrentClient, requestAdmission } from "../platform/http/middleware.js";
import { SkillContextSchema } from "@palmagent/shared";
import { AGENT_CLI_COMPATIBILITY } from "@palmagent/shared";
import { handleError } from "../platform/http/errors.js";
import { authRoutes } from "../modules/auth/adapters/inbound/http.js";
import { agentRoutes } from "../modules/agents/adapters/inbound/http.js";
import { taskAccountRoutes } from "../modules/tasks/adapters/inbound/account-http.js";
import { taskRoutes } from "../modules/tasks/adapters/inbound/http.js";
import { repoRoutes } from "../modules/spaces/adapters/inbound/http.js";
import { routineRoutes } from "../modules/routines/adapters/inbound/http.js";
import { pushRoutes } from "../modules/tasks/adapters/inbound/push-http.js";
import { updateSettingsRoutes } from "../modules/installation/adapters/inbound/http.js";
import { settingsRoutes } from "../modules/spaces/adapters/inbound/settings-http.js";
import { staticFiles } from "../platform/http/static.js";
import { sessionStream } from "../modules/tasks/adapters/inbound/stream.js";
import type { HttpDependencies } from "./http-dependencies.js";

function initialPinkyLanguage(header: string): import("@palmagent/shared").PinkyLanguage {
  for (const { type, q } of parseAccept(header)) {
    const language = type.toLowerCase().split("-")[0];
    if (q > 0 && (language === "en" || language === "ko")) return language;
  }
  return "en";
}

export const MAX_BODY_BYTES = 1024 * 1024;
// Only task creation, messages (including queue edits), follow-up and steering
// accept base64 attachments. Decoded media/count limits remain in the service.
export const MAX_IMAGE_BODY_BYTES = HOST_INGRESS_REQUIREMENTS.maxBodyBytes;
const IMAGE_BODY_PATH = /^\/api\/(?:tasks|pinky\/threads)(?:\/[^/]+\/(?:messages(?:\/[^/]+)?|followup|steer))?$/;
export function createApp(deps: HttpDependencies, view?: import("hono").MiddlewareHandler) {
  const { service, config } = deps;
  const conversationService = (id?: string) => isPinkyThreadId(id) && deps.pinky ? deps.pinky.service : service;
  const app = new Hono();
  app.onError(handleError);
  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.use("*", requestMeasurements(deps.measurements, deps.requestLoad ?? { active: 0 }));
  app.use("*", securityHeaders(deps.auth.origin), versionHeader(deps), authBudget(), authenticate(deps), requireCurrentClient(deps), requestAdmission(deps));
  const limitBody = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: "request body too large" }, 413) });
  const standardBody = limitBody(MAX_BODY_BYTES);
  const imageBody = limitBody(MAX_IMAGE_BODY_BYTES);
  app.use("/api/*", (c, next) => (
    c.req.method === "POST" && IMAGE_BODY_PATH.test(c.req.path) ? imageBody : standardBody
  )(c, next));
  const api = app.get("/api/health", (c) => c.json({ ok: true, updateMaintenance: service.updating, executionProtocol: service.executionProtocol,
    ...(deps.admission ? { updateAdmission: 1, pendingUpdateAdmissions: deps.admission.hasPending?.() ?? false } : {}),
    ...(deps.view ? { view: deps.view.status().state } : {}),
    activeRoutineScripts: deps.routines.activeScriptCount ?? 0,
    updateBlockingRoutineScripts: deps.routines.updateBlockingScriptCount ?? deps.routines.activeScriptCount ?? 0, ...(deps.build ? { build: deps.build } : {}) }, 200))
    .route("/api/auth", authRoutes(deps))
    .route("/api/agents", agentRoutes(deps))
    .get("/api/compatibility", (c) => c.json({ agents: AGENT_CLI_COMPATIBILITY }, 200))
    .get("/api/model-catalog", query(ModelCatalogQuerySchema), async (c) => {
      const input = c.req.valid("query");
      const task = input.taskId ? conversationService(input.taskId).getTask(input.taskId) : undefined;
      const agent = task?.agent ?? input.agent ?? "codex";
      c.header("Cache-Control", "no-store");
      return c.json(await deps.modelCatalog.get(agent, task?.sessionControl?.home ?? service.providerHome(agent, input.accountId)), 200);
    })
    .get("/api/usage", async (c) => c.json({ usage: await service.usage() }, 200))
    .get("/api/stream", query(StreamQuerySchema), (c) => {
      const q = c.req.valid("query");
      return sessionStream(c, isPinkyThreadId(q.task) && deps.pinky ? { ...deps, ...deps.pinky } : deps, q);
    })
    .get("/api/skills", query(SkillContextSchema), async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(await conversationService(c.req.valid("query").taskId).availableSkills(c.req.valid("query")), 200);
    })
    .route("/api/voice", voiceRoutes(deps))
    .route("/api/terminals", terminalRoutes(deps))
    .route("/api/tasks", taskRoutes(deps))
    .use("/api/pinky/*", async (c, next) => {
      if (!deps.pinky) return c.json({ error: "Pinky unavailable" }, 503);
      const preference = deps.pinky.service;
      const accepted = c.req.header("Accept-Language");
      if (!(c.req.method === "GET" && c.req.path === "/api/pinky/preference") && accepted?.trim() && !preference.pinkyLanguage()) preference.setPinkyLanguage(initialPinkyLanguage(accepted), true);
      await next();
    })
    .get("/api/pinky/results/:id/:job", c => {
      c.header("Cache-Control", "no-store");
      const record = deps.pinky!.workers.result(c.req.param("id"), c.req.param("job"));
      return c.json({ report: record?.original ?? null }, 200);
    })
    .get("/api/pinky/activity/:id", c => {
      c.header("Cache-Control", "no-store");
      return c.json(deps.pinky!.workers.activity(c.req.param("id")), 200);
    })
    .post("/api/pinky/activity/:id", jsonBody(PinkyActionSchema), async c => {
      const id = c.req.param("id");
      await deps.pinky!.workers.act(id, c.req.valid("json"));
      return c.json(deps.pinky!.workers.activity(id), 200);
    })
    .get("/api/pinky/preference", c => {
      c.header("Cache-Control", "no-store");
      return c.json(deps.pinky!.memory.preference(), 200);
    })
    .put("/api/pinky/preference", jsonBody(PinkyPreferenceChangeSchema), c => {
      c.header("Cache-Control", "no-store");
      return c.json(deps.pinky!.memory.configure(c.req.valid("json")), 200);
    })
    .get("/api/pinky/memory", c => {
      c.header("Cache-Control", "no-store");
      return c.json(deps.pinky!.memory.read(), 200);
    })
    .post("/api/pinky/memory", jsonBody(PinkyMemoryActionSchema), c => {
      c.header("Cache-Control", "no-store");
      return c.json(deps.pinky!.memory.act(c.req.valid("json")), 200);
    })
    .get("/api/pinky/language", c => {
      c.header("Cache-Control", "no-store");
      return c.json({ language: deps.pinky!.service.pinkyLanguage() ?? "en" }, 200);
    })
    .put("/api/pinky/language", jsonBody(PinkyLanguageSettingsSchema), c => {
      const settings = c.req.valid("json");
      deps.pinky!.service.setPinkyLanguage(settings.language);
      return c.json(settings, 200);
    })
    .get("/api/pinky/home", c => {
      c.header("Cache-Control", "no-store");
      return c.json({ task: deps.pinky!.service.pinkyHome() ?? null });
    })
    .post("/api/pinky/search", jsonBody(PinkySearchSchema), c => {
      c.header("Cache-Control", "no-store");
      return c.json({ messages: deps.pinky!.service.searchPinkyMessages(c.req.valid("json").query) });
    })
    .post("/api/pinky/home", jsonBody(PinkyHomeSchema), c => c.json({ task: deps.pinky!.service.openPinkyHome(c.req.valid("json")) }))
    .route("/api/pinky/threads", taskRoutes({ service: deps.pinky?.service ?? service, legacyThreads: () => service.listPinkyThreads(),
      legacyReceipt: input => input.origin === "pinky" && input.repoId !== PINKY_WORKSPACE_ID ? service.createdTask(input) : undefined }))
    .route("/api/settings/accounts", taskAccountRoutes(deps))
    .route("/api", repoRoutes({ service, discovery: new SpaceDiscoveryService(localSpaceDiscovery, deps.settings, deps.spaceCatalog) }))
    .route("/api/routines", routineRoutes(deps))
    .route("/api/push", pushRoutes(deps))
    .route("/api/settings/updates", updateSettingsRoutes(deps))
    .route("/api/settings/repos", settingsRoutes(deps))
    .route("/api/settings/telemetry", telemetryRoutes(deps.telemetry, deps.auth.enabled));
  app.get("*", view ?? staticFiles(config.staticDir));
  return api;
}
