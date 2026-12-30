import { request } from "node:http";
import { lstatSync } from "node:fs";
import { sessionSocket } from "../../../../platform/ipc/session-socket.js";
export { sessionSocket } from "../../../../platform/ipc/session-socket.js";
import type { TerminalSession } from "@palmagent/shared/terminals";
import type { DispatchSessionRequest } from "@palmagent/shared";

type DispatchResult = { task: { taskId: string; sessionControl?: { owner: string; connection?: string; error?: string; recheck?: string } } };
type TerminalDestination = Pick<TerminalSession, "id" | "title" | "taskId" | "repoId">;

export function localSessionRequest(directory: string, body: DispatchSessionRequest) {
  return controlRequest<DispatchResult>(directory, "/dispatch", body);
}

export function localTerminalDestination(directory: string, id: string) {
  return controlRequest<{ terminal: TerminalDestination | null }>(directory, `/terminals/${id}/continuation`, undefined, { terminal: null });
}

export function controlRequest<T>(dataDir: string, path: string, body?: object, onNotFound?: T): Promise<T> {
  return new Promise((resolve, reject) => {
    const stat = lstatSync(sessionSocket(dataDir));
    if (!stat.isSocket() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) throw new Error("Session control socket must be private and owned by this account");
    const req = request({ socketPath: sessionSocket(dataDir), path, method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, timeout: path === "/dispatch" ? 300_000 : 10_000 }, (res) => {
      let text = "";
      res.on("data", (chunk) => { text += chunk; if (text.length > 1_000_000) req.destroy(new Error("Control response too large")); });
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode === 404 && onNotFound !== undefined) { resolve(onNotFound); return; }
        try { const value = JSON.parse(text); if (res.statusCode !== 200) reject(Object.assign(new Error(value.error ?? "Session dispatch failed"), { code: value.code })); else resolve(value); }
        catch (error) { reject(error); }
      });
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("Local session control timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end(body && JSON.stringify(body));
  });
}
