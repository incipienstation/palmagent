import type { StoredCredential } from "../../../domain/credential.js";

export interface AuthRepository {
  ceremony?(op: { scope: "passkey" | "github" } & (
    { action: "put"; key: string; entry: object } |
    { action: "take"; key: string; state?: string } |
    { action: "clear"; tokens?: string[] })): unknown;
  sessionStatus?(token: string | undefined, ttl: number, label?: string): { authenticated: boolean; credentialCount: number };
  devices?(token: string, ttl: number, action?: import("@palmagent/shared").DeviceAction): {
    devices: import("@palmagent/shared").SignedInDevice[]; revoked: string[];
  } | undefined;
  checkSession?(token: string, ttl: number, label?: string): boolean;
  observeSessions?(change: () => void): () => void;
  transaction<T>(work: () => T): T;
  authEpoch(): number;
  countCredentials(): number;
  getSession(token: string): { token: string; createdAt: number; expiresAt: number; lastActiveAt?: number | null } | undefined;
  recordActivity(token: string, now: number, label: string): void;
  listSessions(now: number, createdAfter: number): Array<{
    token: string; id: string; createdAt: number; lastActiveAt: number | null; label: string | null;
  }>;
  deleteSession(token: string): void;
  revokeSessions(method?: "github" | "passkey"): void;
  deleteCredential(credentialId: string): boolean;
  createSession(token: string, createdAt: number, expiresAt: number, label?: string, method?: "github" | "passkey"): void;
  getEnrollToken(token: string, now: number): { sessionToken?: string } | undefined;
  listCredentials(): StoredCredential[];
  consumeEnrollToken(token: string, now: number): boolean;
  insertCredential(credential: StoredCredential): void;
  getCredential(id: string): StoredCredential | undefined;
  bumpCredentialCounter(id: string, counter: number, lastUsedAt: number): void;
  createEnrollToken(token: string, expiresAt: number, sessionToken?: string): void;
}
