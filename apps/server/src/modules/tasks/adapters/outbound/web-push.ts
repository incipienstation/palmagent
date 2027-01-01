import { readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createRequire } from "node:module";
import type webpush from "web-push";
import type { PushPayload, PushSubscriptionJson } from "@palmagent/shared";
import type { PushRepository } from "../../application/ports/outbound/notifications.js";
import { ensurePrivateFile, ensurePrivateParent } from "../../../../platform/filesystem/private-files.js";

// Web Push. VAPID keys are generated once and persisted next to the DB so
// subscriptions survive restarts (rotating keys would orphan every subscriber).
// Sends are fire-and-forget: a push failure must never affect the task loop.
// 404/410 from the push service mean the subscription is gone — prune it.

export class PushService {
  private closed = false;
  private legacy?: typeof webpush;
  close(): void { this.closed = true; }

  private publicKey: string;
  private readonly enabled: boolean;

  constructor(
    private readonly db: PushRepository,
    keyPath: string,
    subject: string | undefined,
    private readonly native?: { requestPush(request: object): unknown },
  ) {
    // PUSH_SUBJECT is optional with no default — unset means Web Push is simply
    // disabled (we never fabricate a VAPID contact address). See config.ts.
    if (!subject) {
      this.enabled = false;
      this.publicKey = "";
      console.log("[push] disabled — set PUSH_SUBJECT (a mailto: or https URL) to enable Web Push");
      return;
    }
    if (native) {
      this.enabled = true;
      this.publicKey = native.requestPush({ keyPath, subject }) as string;
      return;
    }
    // Compatibility for source runs without a Go owner.
    this.legacy = createRequire(import.meta.url)("web-push") as typeof webpush;
    const keys = loadOrCreateVapidKeys(keyPath, this.legacy);
    this.publicKey = keys.publicKey;
    this.legacy.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    this.enabled = true;
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  subscribe(sub: PushSubscriptionJson): void {
    if (!sub?.endpoint) throw new Error("subscription.endpoint is required");
    this.db.upsertPushSub(sub, Date.now());
  }

  unsubscribe(endpoint: string): void {
    if (!endpoint) throw new Error("endpoint is required");
    this.db.deletePushSub(endpoint);
  }

  // Broadcast to every stored subscription. Never throws.
  notify(payload: PushPayload, endpoint?: string): void {
    if (this.closed || !this.enabled) return; // push disabled (no PUSH_SUBJECT)
    if (this.native) {
      try { this.native.requestPush({ payload, endpoint }); }
      catch { console.error("[push] could not submit notification"); }
      return;
    }
    const subs = this.db.listPushSubs();
    if (!subs.length) return;
    const body = JSON.stringify(payload);
    for (const sub of subs) {
      if (endpoint && sub.endpoint !== endpoint) continue;
      this.legacy!
        .sendNotification(sub as webpush.PushSubscription, body, { TTL: 3600 })
        .catch((err: { statusCode?: number }) => {
          if (this.closed) return;
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            this.db.deletePushSub(sub.endpoint); // subscription expired/revoked
          } else {
            console.error(`[push] send failed (${err?.statusCode ?? "?"})`);
          }
        });
    }
  }
}

function loadOrCreateVapidKeys(path: string, webpush: typeof import("web-push")): { publicKey: string; privateKey: string } {
  let parsed: { publicKey?: string; privateKey?: string } | undefined;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    /* missing or corrupt */
  }
  if (parsed?.publicKey && parsed.privateKey) {
    // Permission failures must fail closed rather than rotate a valid keypair.
    ensurePrivateFile(path);
    return { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
  }
  const keys = webpush.generateVAPIDKeys();
  ensurePrivateParent(dirname(path));
  writeFileSync(path, JSON.stringify(keys, null, 2), { mode: 0o600 });
  ensurePrivateFile(path);
  console.log(`[push] generated new VAPID keypair at ${path}`);
  return keys;
}
