import { Hono } from "hono";
import { TaskAccountChangeSchema } from "@palmagent/shared";
import { jsonBody } from "../../../../platform/http/input.js";
import { requireSignIn } from "../../../../platform/http/middleware.js";
import type { SessionAccess } from "../../../../platform/http/types.js";
import type { TaskUseCases } from "../../application/ports/inbound/task-use-cases.js";

export function taskAccountRoutes({ service, auth }: { service: TaskUseCases; auth: SessionAccess }) {
  const status = () => ({ ...service.listAccounts(), writable: auth.enabled });
  return new Hono().get("/", c => { c.header("cache-control", "no-store"); return c.json(status(), 200); })
    .patch("/", requireSignIn(auth.enabled, "Sign-in must be enabled to manage accounts."), jsonBody(TaskAccountChangeSchema), c => {
      service.changeAccount(c.req.valid("json"));
      return c.json(status(), 200);
    });
}
