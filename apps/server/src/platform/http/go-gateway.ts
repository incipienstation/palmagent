import { connectMetadata, type MetadataSource } from "./metadata.js";
import { contentPolicy } from "./middleware.js";
import { chmodSync, statSync } from "node:fs";
import { lookup } from "node:dns/promises";
import type { Server } from "node:http";
import { join } from "node:path";
import { applicationRequest } from "../ipc/application-runtime.js";

export async function openGoGateway(server: Server, api: { taskApiDir: string },
  config: { dbPath: string; host: string; port: number; authEnabled: boolean; sessionTtlMs: number; cookieName: string; authOrigin?: string; keepAliveMs?: number }, source: MetadataSource, handoff?: string, version?: string) {
  const path = join(api.taskApiDir, "routes.sock");
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => { server.off("error", reject); resolve(); });
  });
  chmodSync(path, 0o600);
  const db = statSync(config.dbPath, { bigint: true });
  const { address: host } = await lookup(config.host);
  const disconnect = await connectMetadata(api.taskApiDir, source, version);
  try {
    const { status, value } = await applicationRequest(api, "/v1/gateway", "POST", {
      host, port: config.port, handoff, version, contentPolicy: contentPolicy(config.authOrigin ?? ""), reusePort: Boolean(handoff), database: `${db.dev}:${db.ino}`,
      authOrigin: config.authOrigin, keepAliveMs: config.keepAliveMs, authEnabled: config.authEnabled, cookieName: config.cookieName, sessionTtlMs: config.sessionTtlMs,
    });
    if (status !== 200) throw new Error("Unable to bind Go HTTP gateway");
    return {
      port: (value as { port: number }).port,
      async close() { try { await applicationRequest(api, "/v1/gateway", "DELETE"); } finally { disconnect(); } },
    };
  } catch (error) { disconnect(); throw error; }
}
