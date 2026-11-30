import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { hc } from "hono/client";
import { EmptyBodySchema, HistoryQuerySchema, IdParamsSchema, RegisterOptionsSchema, RenameTaskSchema } from "@palmagent/shared/requests";
import { jsonBody, params, query } from "../../src/platform/http/input.js";
import { handleError } from "../../src/platform/http/errors.js";

test("validated JSON preserves empty bodies, missing content types, and safe errors", async () => {
  let mutations = 0;
  const app = new Hono().onError(handleError)
    .post("/empty", jsonBody(EmptyBodySchema), (c) => c.json(c.req.valid("json"), 200))
    .post("/register", jsonBody(RegisterOptionsSchema), (c) => c.json(c.req.valid("json"), 200))
    .patch("/rename", jsonBody(RenameTaskSchema), (c) => { mutations++; return c.json(c.req.valid("json"), 200); });
  for (const [path, headers] of [["/register", undefined], ["/empty", { "content-type": "application/json" }]] as const) {
    const response = await app.request(path, { method: "POST", headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {});
  }
  // Fetch supplies text/plain for string bodies. Bytes let the caller omit Content-Type.
  const body = new TextEncoder().encode('{"title":"  updated  ","ignored":true}');
  for (const headers of [undefined, { "content-type": "text/plain" }, { "content-type": "application/json" }]) {
    const response = await app.request("/rename", { method: "PATCH", headers, body });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { title: "updated" });
  }
  const accepted = mutations;
  for (const body of ["{", "null", "[]", '{"title":12}', '{"title":"private\\nvalue"}']) {
    const response = await app.request("/rename", { method: "PATCH", body });
    assert.equal(response.status, 400);
    assert.doesNotMatch(await response.text(), /private|value/);
  }
  assert.equal(mutations, accepted);
});

test("Hono RPC preserves encoded params and validates history cursor strings", async () => {
  const app = new Hono().onError(handleError).get("/tasks/:id", params(IdParamsSchema), query(HistoryQuerySchema), (c) =>
    c.json({ id: c.req.valid("param").id, before: c.req.valid("query").before }, 200));
  const client = hc<typeof app>("http://localhost", { fetch: (input: string | Request | URL, init?: RequestInit) => app.request(input instanceof URL ? input.toString() : input, init) });
  const response = await client.tasks[":id"].$get({ param: { id: encodeURIComponent("id /?#한") }, query: { before: "12" } });
  assert.deepEqual(await response.json(), { id: "id /?#한", before: "12" });
  const repeated = await app.request("/tasks/fixture?before=12&before=invalid");
  assert.deepEqual(await repeated.json(), { id: "fixture", before: "12" });
  for (const before of ["0", "-1", "NaN", "9007199254740992"]) {
    assert.equal((await app.request(`/tasks/fixture?before=${before}`)).status, 400);
  }
});
