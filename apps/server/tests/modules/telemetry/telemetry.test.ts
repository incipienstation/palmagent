import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { TELEMETRY, type TelemetryResource } from "@palmagent/shared/telemetry";
import { MetricAggregate } from "../../../src/modules/telemetry/domain/aggregate.js";
import { TelemetryProducer } from "../../../src/modules/telemetry/adapters/outbound/producer.js";
import { readTelemetryChoice, telemetrySettings } from "../../../src/modules/telemetry/adapters/outbound/preference.js";
import { NativeMetricReader, NativeMetricCollector } from "../../../src/modules/telemetry/adapters/outbound/native-metrics.js";
import { metricPayload } from "../../../src/modules/telemetry/adapters/outbound/wire.js";
import { telemetryRoutes } from "../../../src/modules/telemetry/adapters/inbound/http.js";
import { requestMeasurements, requestOperation } from "../../../src/platform/http/performance.js";
import { handleError } from "../../../src/platform/http/errors.js";

const resource: TelemetryResource = { service: "palmagent.web", version: "0.1.0-alpha.1",
  implementation: "node", os: "linux", arch: "amd64", source: "synthetic" };
function fixture(t: test.TestContext, fetcher?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), "palmagent-metrics-"));
  const path = join(dir, "telemetry.json");
  const producer = new TelemetryProducer({ preferencePath: path, resource, available: true, concurrency: () => 1, fetcher });
  const settings = telemetrySettings(path, () => producer.refresh(), true, device => producer.recordClient(device));
  t.after(() => { producer.close(); rmSync(dir, { recursive: true, force: true }); });
  return { producer, settings, path };
}
test("aggregation preserves histogram counts, limits cardinality, and discards content labels", () => {
  const aggregate = new MetricAggregate(1);
  for (const seconds of [0, .001, .006, 90]) aggregate.observe("palmagent.operation.duration", seconds, {
    concurrency: "1", operation: "storage.write", outcome: "success", ...{ path: "/private/marker" },
  });
  aggregate.observe("palmagent.operation.duration", 1, { concurrency: "1", operation: "/private/marker", outcome: "success" });
  aggregate.observe("palmagent.process.memory.usage", 10, { concurrency: "1" });
  const points = aggregate.drain();
  assert.equal(points.length, 1);
  assert.equal(points[0].count, 4);
  assert.equal(points[0].buckets.reduce((a, b) => a + b), 4);
  assert.equal(points[0].buckets[0], 2);
  assert.equal(points[0].buckets.at(-1), 1);
  const body = JSON.stringify(metricPayload(resource, points, 100, 101));
  assert(!body.includes("private"));
  assert(body.includes('"aggregationTemporality":1'));
  assert.deepEqual(aggregate.drain(), []);
});
test("no samples before disclosure; retries preserve identity; opt-out clears retained producers and queues", async t => {
  const requests: { id: string; body: string }[] = [];
  const f = fixture(t, (async (_url, init) => {
    requests.push({ id: (init!.headers as Record<string, string>)["x-palmagent-batch-id"], body: String(init!.body) });
    return new Response(null, { status: requests.length === 1 ? 503 : 200 });
  }) as typeof fetch);
  const retained = new TelemetryProducer({ preferencePath: f.path, resource, available: true, concurrency: () => 1,
    fetcher: (async () => { assert.fail("disabled retained producer uploaded"); }) as typeof fetch });
  t.after(() => retained.close());
  f.producer.start();
  f.producer.operation("http.tasks.read", .02, "success", 1);
  f.producer.flush(); await f.producer.send();
  assert.equal(requests.length, 0);
  assert.equal(f.settings.status().pendingDisclosure, true);
  f.settings.change(true); retained.refresh();
  assert.equal(readTelemetryChoice(f.path)?.enabled, true);
  f.producer.operation("http.tasks.read", .02, "success", 1);
  f.producer.flush(); await f.producer.send(); await f.producer.send();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(JSON.parse(requests[0].body).resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints[0].count, 1);
  retained.operation("storage.write", .01, "success", 1); retained.flush();
  const finish = f.producer.beginOperation("http.tasks.write", 1);
  f.settings.change(false);
  await retained.send();
  assert.equal(retained.active, false);
  f.settings.change(true); finish("success");
  f.producer.flush(); await f.producer.send();
  assert.equal(requests.length, 2, "an operation spanning a preference change must be dropped");
  writeFileSync(f.path, '{"enabled":true}');
  f.producer.refresh();
  assert.equal(f.producer.active, false);
});
test("an older receiver can reject image capture metrics without losing existing operations", async t => {
  const sent: string[] = [];
  const f = fixture(t, async (_url, init) => {
    const body = String(init?.body);
    sent.push(body);
    return new Response(null, { status: body.includes("image.capture") ? 400 : 204 });
  });
  f.settings.change(true);
  f.producer.operation("image.capture", .01, "unavailable", 1);
  f.producer.operation("http.tasks.read", .02, "success", 1);
  f.producer.flush();
  await f.producer.send();
  await f.producer.send();
  assert.deepEqual(sent.map(body => [body.includes("http.tasks.read"), body.includes("image.capture")]),
    [[true, false], [false, true]]);
});
test("opt-out aborts an in-flight upload; unavailable builds never collect", async t => {
  let signal: AbortSignal | undefined;
  const f = fixture(t, (async (_url, init) => {
    signal = init?.signal as AbortSignal;
    return new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
  }) as typeof fetch);
  f.settings.change(true);
  f.producer.operation("storage.write", .1, "success", 1); f.producer.flush();
  const pending = f.producer.send();
  assert(signal);
  f.settings.change(false);
  await pending;
  assert.equal(signal.aborted, true);
  const disabled = new TelemetryProducer({ preferencePath: f.path, resource, available: false, concurrency: () => 0 });
  f.settings.change(true); disabled.refresh();
  assert.equal(disabled.active, false); disabled.close();
});
test("client opens export bounded category counts only under the current choice", async t => {
  const sent: string[] = [];
  const f = fixture(t, async (_url, init) => { sent.push(String(init?.body)); return new Response(null); });
  const app = telemetryRoutes(f.settings, true); app.onError(handleError);
  const input = { device: "tablet", os: "ios", browser: "safari", browserMajor: 18, viewport: "640-1023" };
  const post = (body: object) => app.request("/client", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await post(input);
  f.settings.change(true);
  assert.equal((await post({ ...input, model: "private" })).status, 400);
  assert.equal((await post({ ...input, os: "private" })).status, 400);
  assert.equal((await post(input)).status, 204);
  await post({ ...input, device: "phone" });
  f.producer.flush(); await f.producer.send();
  const metrics = JSON.parse(sent[0]).resourceMetrics[0].scopeMetrics[0].metrics;
  const counts = new Map<string,string>();
  for (const metric of metrics) {
    assert.equal(metric.name, "palmagent.client.opens");
    assert.equal(metric.sum.isMonotonic, true);
    const [point] = metric.sum.dataPoints;
    const [attribute] = point.attributes;
    assert.equal(point.attributes.length, 1);
    assert.equal(attribute.key, "category");
    counts.set(attribute.value.stringValue, point.asInt);
  }
  assert.deepEqual(counts, new Map(Object.entries({
    "device.tablet": "1", "device.phone": "1", "os.ios": "2", "browser.safari": "2", "browserVersion.safari.18": "2", "viewport.640-1023": "2",
  })));
  await post(input); f.producer.flush();
  await post(input); f.settings.change(false);
  await post(input); f.settings.change(true);
  f.producer.flush(); await f.producer.send();
  assert.equal(sent.length, 1);
});
test("daemon deltas handle restart, reset, duplicate snapshots, and reject arbitrary attributes", () => {
  const reader = new NativeMetricReader(), now = Date.now();
  const revision = "00000000-0000-4000-8000-000000000001";
  const aggregate = new MetricAggregate();
  aggregate.observe("palmagent.operation.duration", .002, { concurrency: "1", operation: "daemon.list", outcome: "success" });
  const [point] = aggregate.drain();
  const snapshot = (n: number, epoch = 1, instance = "local-only-instance") => ({ version: "0.1.0-alpha.2", instance,
    telemetry: { schemaVersion: 1, revision, epoch, startedAt: now - 10000, sampledAt: now - 1000 + n,
      points: [{ ...point, count: n, sum: point.sum * n, buckets: point.buckets.map(value => value * n) }] } });
  assert.equal(reader.read(snapshot(1), revision, now), undefined);
  const delta = reader.read(snapshot(3), revision, now)!;
  assert.equal(delta.version, "0.1.0-alpha.2");
  assert.equal(delta.points[0].count, 2);
  assert.equal(reader.read(snapshot(3), revision, now), undefined);
  assert.equal(reader.read(snapshot(4, 2), revision, now)!.points[0].count, 4);
  assert.equal(reader.read(snapshot(5, 2, "new-instance"), revision, now), undefined);
  const unsafe = snapshot(6, 2, "new-instance");
  Object.assign(unsafe.telemetry.points[0].attributes, { path: "/private/marker" });
  assert.equal(reader.read(unsafe, revision, now), undefined);
  assert.equal(reader.read(snapshot(7), "different-revision", now), undefined);
});
test("HTTP metrics separate operations, omit streaming lifetimes, and count handled errors", async t => {
  const sent: string[] = [];
  const f = fixture(t, (async (_url, init) => { sent.push(String(init!.body)); return new Response(null); }) as typeof fetch);
  f.settings.change(true);
  const load = { active: 0 }, app = new Hono();
  app.use("*", requestMeasurements(f.producer, load));
  app.get("/api/tasks/:id", c => c.json({ error: "private-marker" }, 404));
  app.get("/api/stream", c => c.text("stream"));
  await app.request("/api/tasks/private-id");
  await app.request("/api/stream");
  assert.equal(load.active, 0);
  f.producer.flush(); await f.producer.send();
  assert.equal(sent.length, 1);
  assert(!sent[0].includes("private"));
  const attrs = JSON.parse(sent[0]).resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints[0].attributes;
  assert(attrs.some((a: { key: string; value: { stringValue: string } }) => a.key === "outcome" && a.value.stringValue === "error"));
  assert.equal(requestOperation("/api/stream", "GET"), undefined);
  assert(TELEMETRY.operations.includes(requestOperation("/api/tasks", "POST")!));
});
test("HTTP diagnostic groups stay bounded and omit provider streams and telemetry settings", async t => {
  const cases: [string, string, string | undefined][] = [
    ["/api/agents", "GET", "http.agents.read"],
    ["/api/agents/codex/limits", "GET", "http.agents.limits"],
    ["/api/agents/claude/limits", "HEAD", "http.agents.limits"],
    ["/api/agents/codex/update", "POST", "http.agents.write"],
    ["/api/model-catalog", "GET", "http.models.read"],
    ["/api/skills", "GET", "http.skills.read"],
    ["/api/settings/updates", "GET", "http.installation.read"],
    ["/api/settings/updates", "POST", "http.installation.write"],
    ["/api/settings/updates", "PATCH", "http.installation.write"],
    ["/api/settings/repos", "GET", "http.settings.read"],
    ["/api/settings/repos", "PATCH", "http.settings.write"],
    ["/api/agents/stream", "GET", undefined],
    ["/api/settings/telemetry", "PATCH", undefined],
    ["/api/settings/telemetry/status", "GET", undefined],
    ["/api/agents-private-marker", "GET", "http.request"],
    ["/api/model-catalog/private-marker", "GET", "http.request"],
    ["/api/unknown/private-marker", "GET", "http.request"],
  ];
  for (const [path, method, expected] of cases) {
    assert.equal(requestOperation(path, method), expected);
    if (expected) assert(TELEMETRY.operations.includes(expected));
  }
  const sent: string[] = [];
  const f = fixture(t, (async (_url, init) => { sent.push(String(init!.body)); return new Response(null); }) as typeof fetch);
  f.settings.change(true);
  const load = { active: 0 }, app = new Hono();
  app.use("*", requestMeasurements(f.producer, load));
  app.get("/api/agents/stream", c => { assert.equal(load.active, 0); return c.text("stream"); });
  app.get("/api/agents/:agent/limits", c => c.json({ error: "private-marker" }, 503));
  app.get("/api/skills", c => c.json({ skills: [] }));
  await app.request("/api/agents/stream");
  await app.request("/api/agents/codex/limits?home=private-marker");
  await app.request("/api/skills?cwd=private-marker");
  assert.equal(load.active, 0);
  f.producer.flush(); await f.producer.send();
  assert.equal(sent.length, 1);
  assert(!sent[0].includes("private-marker"));
  const metrics = JSON.parse(sent[0]).resourceMetrics[0].scopeMetrics[0].metrics;
  const points = metrics.flatMap((metric: { histogram: { dataPoints: unknown[] } }) => metric.histogram.dataPoints);
  const labels = points.map((point: { attributes: { key: string; value: { stringValue: string } }[] }) =>
    Object.fromEntries(point.attributes.map(a => [a.key, a.value.stringValue])));
  assert.deepEqual(labels.map((a: Record<string, string>) => [a.operation, a.outcome]).sort(), [
    ["http.agents.limits", "error"], ["http.skills.read", "success"],
  ]);
});
test("settings require enabled auth, validate inputs, persist choice, and retain the default until disclosure", async t => {
  const f = fixture(t);
  const request = (body: unknown) => ({ method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const unauthenticated = telemetryRoutes(f.settings, false); unauthenticated.onError(handleError);
  assert.equal((await unauthenticated.request("/", request({ enabled: true }))).status, 403);
  const app = telemetryRoutes(f.settings, true); app.onError(handleError);
  assert.equal((await app.request("/", request({ enabled: true, extra: "private" }))).status, 400);
  assert.equal((await app.request("/", request({ enabled: true }))).status, 400);
  assert.equal((await app.request("/", request({ enabled: true, retentionDays: 7 }))).status, 400);
  assert.equal((await app.request("/", request({ enabled: true, retentionDays: 180 }))).status, 400);
  assert.equal((await app.request("/", request({ enabled: true, retentionDays: 180, clientDevices: true }))).status, 200);
  assert.equal((await app.request("/", request({ enabled: false }))).status, 200);
  assert.equal(JSON.parse(readFileSync(f.path, "utf8")).enabled, false);
  assert.deepEqual(await (await app.request("/")).json(), { enabled: false, pendingDisclosure: false, available: true });
});

test("earlier opt-outs survive and earlier opt-ins wait for device disclosure before uploading", async t => {
  const urls: string[] = [];
  const f = fixture(t, (async url => { urls.push(String(url)); return new Response(null); }) as typeof fetch);
  const legacy = { schemaVersion: 1, enabled: false, disclosed: true, revision: "00000000-0000-4000-8000-000000000001" };
  for (const schemaVersion of [1, 2]) {
    writeFileSync(f.path, JSON.stringify({ ...legacy, schemaVersion }));
    assert.deepEqual(f.settings.status(), { available: true, enabled: false, pendingDisclosure: false });
    f.producer.refresh(); assert.equal(f.producer.active, false);
    writeFileSync(f.path, JSON.stringify({ ...legacy, schemaVersion, enabled: true }));
    assert.equal(f.settings.status().pendingDisclosure, true);
    f.producer.refresh(); assert.equal(f.producer.active, false);
  }
  f.producer.operation("storage.write", .1, "success", 1); f.producer.flush(); await f.producer.send();
  assert.deepEqual(urls, []);
  f.settings.change(true);
  assert.equal(JSON.parse(readFileSync(f.path, "utf8")).schemaVersion, 3);
  f.producer.operation("storage.write", .1, "success", 1); f.producer.flush(); await f.producer.send();
  assert.deepEqual(urls, ["https://telemetry.palmagent.dev/v2/metrics"]);
});

test("application exports carry native identity and never replay on attachment, failure or opt-out", async t => {
  const sent: string[] = [];
  const f = fixture(t, (async (_url, init) => { sent.push(String(init!.body)); return new Response(null); }) as typeof fetch);
  f.settings.change(true);
  const revision = readTelemetryChoice(f.path)!.revision;
  const now = Date.now(), aggregate = new MetricAggregate();
  aggregate.observe("palmagent.operation.duration", .002, { concurrency: "1", operation: "routine.storage.write", outcome: "error" });
  const [point] = aggregate.drain();
  let count = 1, instance = "owner-one", fail = false;
  const terminals: unknown[] = [];
  const collector = new NativeMetricCollector("palmagent.application", async () => {
    if (fail) throw new Error("unavailable");
    return { version: "0.1.0-alpha.2", instance, terminals: terminals.splice(0), telemetry: { schemaVersion: 1, revision, epoch: 1,
      startedAt: now - 10000, sampledAt: now - 1000 + count,
      points: [{ ...point, count, sum: point.sum * count, buckets: point.buckets.map(n => n * count) }] } };
  }, f.path, f.producer);
  t.after(() => collector.close());
  await collector.poll(); await f.producer.send(); assert.equal(sent.length, 0);
  count = 3; await collector.poll(); await f.producer.send();
  assert.equal(sent.length, 1);
  const body = JSON.parse(sent[0]).resourceMetrics[0];
  const attrs = Object.fromEntries(body.resource.attributes.map((a: { key: string; value: { stringValue: string } }) => [a.key, a.value.stringValue]));
  assert.equal(attrs["service.name"], "palmagent.application");
  assert.equal(attrs["runtime.implementation"], "rust");
  assert.equal(attrs["service.version"], "0.1.0-alpha.2");
  assert.equal(body.scopeMetrics[0].metrics[0].histogram.dataPoints[0].count, 2);
  assert(!sent[0].includes(instance));
  count = 2; await collector.poll(); count = 4; await collector.poll(); await f.producer.send();
  assert.equal(JSON.parse(sent[1]).resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints[0].count, 1);
  fail = true; await collector.poll(); fail = false; count = 6; await collector.poll();
  instance = "owner-two"; count = 7; await collector.poll(); await f.producer.send(); assert.equal(sent.length, 2);
  aggregate.observe("palmagent.operation.duration", .01, { concurrency: "1", operation: "terminal.start", outcome: "success" });
  const terminal = { version: "0.1.0-alpha.1", telemetry: { schemaVersion: 1, revision, epoch: 1,
    startedAt: now - 1000, sampledAt: now, points: aggregate.drain() } };
  terminals.push({ ...terminal, id: "private" }, { ...terminal, telemetry: { ...terminal.telemetry, points: [point] } }, terminal);
  await collector.poll(); await f.producer.send(); await f.producer.send();
  assert.equal(sent.length, 3);
  assert.match(sent[2], /palmagent\.terminal/);
  assert.match(sent[2], /0\.1\.0-alpha\.1/);
  assert(!sent[2].includes("private"));
  terminals.push(terminal);
  f.settings.change(false); count = 8; await collector.poll(); await f.producer.send(); assert.equal(sent.length, 3);
});


test("selected reads have matching fixed route and outcome groups on Node, without double-counting", async t => {
  const sent: string[] = [];
  const f = fixture(t, (async (_url, init) => { sent.push(String(init!.body)); return new Response(null); }) as typeof fetch);
  f.settings.change(true);
  const load = { active: 0 }, app = new Hono();
  app.use("*", requestMeasurements(f.producer, load));
  app.get("*", c => c.json({}, Number(c.req.query("status") ?? 200) as 200 | 401 | 503));
  for (const path of ["/api/usage", "/api/tasks/private-id/history?format=transcript", "/api/tasks/private-id/history/changes?format=transcript", "/api/tasks/private-id/history/steps", "/api/tasks/private-id/history/details"]) {
    for (const status of [200, 401, 503]) await app.request(`${path}${path.includes("?") ? "&" : "?"}status=${status}`);
  }
  await app.request("/api/tasks/private-id/history?format=raw&format=transcript");
  assert.equal(load.active, 0);
  f.producer.flush(); await f.producer.send();
  assert.equal(sent.length, 1);
  assert(!sent[0].includes("private-id"));
  const labels = JSON.parse(sent[0]).resourceMetrics[0].scopeMetrics[0].metrics.flatMap((m: { histogram: { dataPoints: { count: number; attributes: { key: string; value: { stringValue: string } }[] }[] } }) => m.histogram.dataPoints.map(p => ({ count: p.count, ...Object.fromEntries(p.attributes.map(a => [a.key, a.value.stringValue])) })));
  assert.equal(labels.length, 16);
  for (const operation of ["usage", "transcript", "changes", "steps", "details"]) for (const outcome of ["success", "client_error", "unavailable"]) {
    assert(labels.some((p: Record<string, unknown>) => p.operation === `http.read.${operation}` && p.outcome === outcome && p.concurrency === "1" && p.count === 1));
  }
  assert(labels.some((p: Record<string, unknown>) => p.operation === "http.tasks.read" && p.count === 1));
});
