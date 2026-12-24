import { watch } from "node:fs";
import { basename, dirname } from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import type { StoredCredential } from "../../domain/credential.js";

type CredentialRow = {
  credential_id: string; public_key: string; counter: number; transports: string | null;
  label: string | null; created_at: number; last_used_at: number | null;
};

function rowToCredential(r: CredentialRow): StoredCredential {
  return {
    credentialId: r.credential_id,
    publicKey: r.public_key,
    counter: r.counter,
    transports: r.transports ? (JSON.parse(r.transports) as string[]) : undefined,
    label: r.label,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  };
}

export class SqliteAuth {
constructor(private readonly db: Database.Database) {}
  observeSessions(change: () => void) {
    const name = basename(this.db.name);
    let pending: ReturnType<typeof setTimeout> | undefined;
    const watcher = watch(dirname(this.db.name), { persistent: false }, (_, file) => {
      if (!file || file === name || file === name + "-wal") {
        pending ??= setTimeout(() => { pending = undefined; change(); }, 20);
      }
    });
    watcher.on("error", change);
    return () => { clearTimeout(pending); watcher.close(); };
  }
  authEpoch(): number {
    return (this.db.prepare("SELECT epoch FROM auth_policy WHERE id = 1").get() as { epoch: number }).epoch;
  }
  transaction<T>(work: () => T): T { return this.db.transaction(work).immediate(); }
insertCredential(c: StoredCredential) {
    this.db.prepare(
      `INSERT INTO webauthn_credentials (credential_id, public_key, counter, transports, label, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      c.credentialId, c.publicKey, c.counter,
      c.transports ? JSON.stringify(c.transports) : null,
      c.label ?? null, c.createdAt, c.lastUsedAt ?? null,
    );
  }

getCredential(credentialId: string): StoredCredential | undefined {
    const row = this.db.prepare(`SELECT * FROM webauthn_credentials WHERE credential_id = ?`).get(credentialId) as
      | CredentialRow
      | undefined;
    return row && rowToCredential(row);
  }

listCredentials(): StoredCredential[] {
    return (this.db.prepare(`SELECT * FROM webauthn_credentials ORDER BY created_at`).all() as CredentialRow[]).map(
      rowToCredential,
    );
  }

countCredentials(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM webauthn_credentials`).get() as { n: number }).n;
  }

bumpCredentialCounter(credentialId: string, counter: number, lastUsedAt: number) {
    this.db.prepare(
      `UPDATE webauthn_credentials SET counter = ?, last_used_at = ? WHERE credential_id = ?`,
    ).run(counter, lastUsedAt, credentialId);
  }

deleteCredential(credentialId: string): boolean {
    return this.db.prepare(`DELETE FROM webauthn_credentials WHERE credential_id = ?`).run(credentialId).changes > 0;
  }

createSession(token: string, createdAt: number, expiresAt: number, label?: string, method?: "github" | "passkey") {
    if (method === "github") {
      this.db.prepare("INSERT INTO auth_sessions (token, created_at, expires_at, label, login_method) VALUES (?, ?, ?, ?, 'github')")
        .run(token, createdAt, expiresAt, label ?? null);
      return;
    }
    this.db.prepare(
      `INSERT INTO auth_sessions (token, created_at, expires_at, label) VALUES (?, ?, ?, ?)`,
    ).run(token, createdAt, expiresAt, label ?? null);
  }

getSession(token: string) {
    // The read-only update gateway can still be serving the previous schema.
    const row = this.db.prepare("SELECT * FROM auth_sessions WHERE token = ?").get(token) as
      | { created_at: number; expires_at: number; last_active_at?: number | null }
      | undefined;
    return row && { token, createdAt: row.created_at, expiresAt: row.expires_at, lastActiveAt: row.last_active_at };
  }

  recordActivity(token: string, now: number, label: string) {
    this.db.prepare("UPDATE auth_sessions SET last_active_at = ?, device_label = ? WHERE token = ?").run(now, label, token);
  }

  listSessions(now: number, createdAfter: number) {
    const rows = this.db.prepare(`SELECT token, created_at AS createdAt, last_active_at AS lastActiveAt, device_label AS label
      FROM auth_sessions WHERE expires_at > ? AND created_at > ?
      ORDER BY coalesce(last_active_at, created_at) DESC`).all(now, createdAfter) as
      Array<{ token: string; createdAt: number; lastActiveAt: number | null; label: string | null }>;
    // Session tokens are random secrets. Only their one-way identifiers leave the server.
    return rows.map(row => ({ ...row, id: createHash("sha256").update(row.token).digest("hex") }));
  }

refreshSession(token: string, expiresAt: number) {
    this.db.prepare(`UPDATE auth_sessions SET expires_at = ? WHERE token = ?`).run(expiresAt, token);
  }

deleteSession(token: string) {
    this.db.prepare(`DELETE FROM auth_sessions WHERE token = ?`).run(token);
  }

pruneExpiredSessions(now: number) {
    this.db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= ?`).run(now);
  }

createEnrollToken(token: string, expiresAt: number, sessionToken?: string) {
    this.db.prepare(`INSERT INTO enroll_tokens (token, expires_at, used_at, session_token) VALUES (?, ?, NULL, ?)`).run(token, expiresAt, sessionToken ?? null);
  }

getEnrollToken(token: string, now: number): { sessionToken?: string } | undefined {
    const row = this.db.prepare(`SELECT session_token FROM enroll_tokens WHERE token = ? AND used_at IS NULL AND expires_at > ?`).get(token, now) as { session_token: string | null } | undefined;
    return row ? { sessionToken: row.session_token ?? undefined } : undefined;
  }

revokeSessions(method?: "github" | "passkey"): void {
    this.db.transaction(() => {
      if (method) this.db.prepare("DELETE FROM auth_sessions WHERE login_method = ?").run(method);
      else this.db.exec("DELETE FROM auth_sessions");
      this.db.exec(`DELETE FROM enroll_tokens;
        DELETE FROM auth_github WHERE slot = 'pending';
        UPDATE auth_policy SET epoch = epoch + 1 WHERE id = 1;`);
    }).immediate();
  }

consumeEnrollToken(token: string, now: number): boolean {
    return (
      this.db
        .prepare(`UPDATE enroll_tokens SET used_at = ? WHERE token = ? AND used_at IS NULL AND expires_at > ?`)
        .run(now, token, now).changes > 0
    );
  }
}
