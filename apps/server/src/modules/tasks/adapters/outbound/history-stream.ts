import { lstatSync, statSync } from "node:fs";
import { get, type IncomingMessage } from "node:http";
import { join } from "node:path";
import type { WatchHistory } from "../../application/ports/inbound/task-use-cases.js";

async function* cursors(response: IncomingMessage, after: number) {
  if (response.statusCode !== 200 || response.headers["content-type"] !== "text/event-stream") {
    response.destroy();
    throw new Error("History subscription refused");
  }
  let pending = "";
  for await (const chunk of response) {
    pending += chunk.toString("utf8");
    let end;
    while ((end = pending.indexOf("\n\n")) >= 0) {
      const match = /^data: (\d+)$/.exec(pending.slice(0, end));
      const through = Number(match?.[1]);
      if (!Number.isSafeInteger(through) || through < after) throw new Error("Invalid history cursor");
      pending = pending.slice(end + 2);
      after = through;
      yield through;
    }
    if (pending.length > 32) throw new Error("Oversized history cursor");
  }
  throw new Error("History subscription ended");
}

export function historyStream(directory: string, dbPath: string): WatchHistory {
  const db = statSync(dbPath, { bigint: true });
  const database = `${db.dev}:${db.ino}`;
  const socketPath = join(directory, "api.sock");
  return async (task, after, signal) => {
    const dir = lstatSync(directory);
    const socket = lstatSync(socketPath);
    if (!dir.isDirectory() || !socket.isSocket() ||
        [dir, socket].some(file => file.uid !== process.geteuid?.() || (file.mode & 0o077))) {
      throw new Error("Expected private Task API socket and directory");
    }
    const path = "/v1/history?" + new URLSearchParams({ task, database, after: String(after) });
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const request = get({ agent: false, socketPath, path, signal }, resolve);
      request.on("error", reject);
      request.setTimeout(15_000, () => request.destroy(new Error("History subscription timed out")));
    });
    const updates = cursors(response, after);
    // The gateway takes a fresh snapshot after readiness, covering this first head.
    await updates.next();
    response.setTimeout(0); // Idle streams wait for a commit or a peer disconnect.
    return updates;
  };
}
