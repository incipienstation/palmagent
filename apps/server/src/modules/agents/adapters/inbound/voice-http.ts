import { Hono } from "hono";
import { z } from "zod";
import { isPinkyThreadId, PINKY_WORKSPACE_ID, VoiceStartSchema, VoiceStopSchema } from "@palmagent/shared";
import { jsonBody, params } from "../../../../platform/http/input.js";
import type { HttpDependencies } from "./http-dependencies.js";

export function voiceRoutes({ service, pinky }: Pick<HttpDependencies, "service" | "pinky">) {
  const id = params(z.object({ id: z.string().uuid() }));
  return new Hono()
    .post("/", jsonBody(VoiceStartSchema), async c => {
      const { context, sdp } = c.req.valid("json");
      const inPinky = isPinkyThreadId(context.taskId) || context.repoId === PINKY_WORKSPACE_ID;
      return c.json(await (inPinky && pinky ? pinky.service : service).startVoice(context, sdp, c.req.raw.signal), 200);
    })
    .post("/:id/heartbeat", id, c => { service.touchVoice(c.req.valid("param").id); return c.json({ ok: true as const }, 200); })
    .delete("/:id", id, jsonBody(VoiceStopSchema), c => {
      const { timings } = c.req.valid("json");
      service.stopVoice(c.req.valid("param").id, timings);
      return c.json({ ok: true as const }, 200);
    });
}
