import { readStream } from "../../../../platform/http/read-stream.js";
import { Hono } from "hono";
import { z } from "zod";
import { ApplicationError } from "../../../../kernel/errors.js";
import { requireSignIn } from "../../../../platform/http/middleware.js";
import { jsonBody, params } from "../../../../platform/http/input.js";
import type { HttpDependencies } from "./http-dependencies.js";

import { AGENT_KINDS } from "@palmagent/shared";

const AgentParams = z.object({ agent: z.enum(AGENT_KINDS) });
const UpdateAgent = z.object({ expectedVersion: z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/).max(100) }).strict();

export function agentRoutes({ agentInstallations, service, auth, config, shutdown }: Pick<HttpDependencies, "agentInstallations" | "service" | "auth" | "config" | "shutdown">) {
  const installations = () => {
    if (!agentInstallations) throw new ApplicationError("service_unavailable", "Agent installation management is unavailable.");
    return agentInstallations;
  };
  const app = new Hono();
  app.use("*", async (c, next) => { c.header("Cache-Control", "no-store"); await next(); });
  return app
    .get("/", async c => c.json({ installations: await installations().list(), canUpdate: auth.enabled }, 200))
    .get("/stream", c => {
      const source = installations();
      return readStream(c, changed => {
        const subscriptions = [source.observe(changed),
          service.observeProviderAccountLimits("claude", changed), service.observeProviderAccountLimits("codex", changed)];
        return () => { for (const off of subscriptions) off(); };
      }, config.keepAliveMs, shutdown);
    })
    .get("/:agent/limits", params(AgentParams), async c => c.json(await service.providerAccountLimits(c.req.valid("param").agent), 200))
    .post("/:agent/update", requireSignIn(auth.enabled, "Sign-in must be enabled to update agent installations."), params(AgentParams), jsonBody(UpdateAgent), async c => {
      if (service.updating) throw new ApplicationError("conflict", "Wait for the Palmagent update to finish.");
      return c.json(await installations().update(c.req.valid("param").agent, c.req.valid("json").expectedVersion), 202);
    });
}
