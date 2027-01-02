import type { GitHubLogin } from "./github-login.js";
import type { AuthUseCases } from "../ports/inbound/auth-use-cases.js";
import type { AuthStatus, AuthCredentials, IssuedToken } from "../../domain/session.js";
import type { AuthAction, DeviceAction, SignedInDevice } from "@palmagent/shared";
import type { Passkeys, AuthSettings, RegistrationResponse, AuthenticationResponse, RegistrationOptions, AuthenticationOptions } from "../ports/outbound/passkeys.js";
import type { AuthRepository } from "../ports/outbound/auth-repository.js";
import { ApplicationError } from "../../../../kernel/errors.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGES = 2000;
interface ChallengeEntry {
  challenge: string;
  expiresAt: number;
  kind: "reg" | "auth" | "reauth" | "grant";
  enrollToken?: string;
  sessionToken?: string;
  epoch?: number;
  action?: AuthAction;
  credentialId?: string;
}

/** One logical owner. Passkey ceremonies and action grants are bounded and single-use. */
export class AuthService implements AuthUseCases {
  private challenges = new Map<string, ChallengeEntry>();
  private get generation(): number { return this.db.authEpoch(); }
  constructor(private readonly db: AuthRepository, private readonly settings: AuthSettings, private readonly passkeys: Passkeys, private readonly github?: GitHubLogin) {}
  get enabled(): boolean { return this.settings.authEnabled; }
  get origin(): string { return this.settings.authOrigin; }
  status(credentials: AuthCredentials): AuthStatus {
    const session = this.db.sessionStatus?.(credentials.sessionToken, this.settings.sessionTtlMs, credentials.deviceLabel)
      ?? { authenticated: this.verifySession(credentials.sessionToken, credentials.deviceLabel), credentialCount: this.db.countCredentials() };
    return { ...session, required: this.enabled, githubEnabled: this.enabled && Boolean(this.github?.available) };
  }

  beginGitHub(setupKey: string | undefined, returnHash: string) {
    if (!this.enabled || !this.github) throw new ApplicationError("forbidden", "GitHub sign-in unavailable.");
    return this.github.begin(setupKey, returnHash);
  }
  async finishGitHub(credentials: AuthCredentials, cookie: string, state: string, code: string) {
    if (!this.enabled || !this.github) throw new ApplicationError("forbidden", "GitHub sign-in unavailable.");
    return this.github.finish(cookie, state, code, () => {
      this.logout(credentials);
      return this.issueSession(credentials, "GitHub", "github");
    });
  }

  /** Neither requests nor live connections extend the original login lifetime. */
  sessionValid(token: string | undefined): boolean {
    return this.checkSession(token);
  }
  observeSession(token: string | undefined, invalidate: () => void) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const check = () => {
      if (closed) return;
      clearTimeout(timer);
      try {
        const session = token && this.db.getSession(token);
        const remaining = session && Math.min(session.expiresAt, session.createdAt + this.settings.sessionTtlMs) - Date.now();
        if (remaining && remaining > 0) {
          timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
          return;
        }
      } catch { /* Fail closed if the session cannot be read. */ }
      invalidate();
    };
    const stop = this.db.observeSessions?.(check);
    queueMicrotask(check);
    return () => { closed = true; clearTimeout(timer); stop?.(); };
  }
  private checkSession(token: string | undefined, deviceLabel?: string): boolean {
    if (!token) return false;
    if (this.db.checkSession) return this.db.checkSession(token, this.settings.sessionTtlMs, deviceLabel);
    const session = this.db.getSession(token), now = Date.now();
    if (!session || session.expiresAt <= now || session.createdAt + this.settings.sessionTtlMs <= now) return false;
    // Stream authorization checks must not make an idle browser appear active.
    if (deviceLabel && (!session.lastActiveAt || now - session.lastActiveAt >= 60_000)) {
      this.db.recordActivity(token, now, deviceLabel);
    }
    return true;
  }
  verifySession(token: string | undefined, deviceLabel?: string): boolean {
    const valid = this.checkSession(token, deviceLabel);
    if (token && !valid) this.db.deleteSession(token);
    return valid;
  }
  private requireSession(credentials: AuthCredentials): string {
    if (!credentials.sessionToken || !this.sessionValid(credentials.sessionToken)) throw new ApplicationError("unauthorized", "Sign in again to continue");
    return credentials.sessionToken;
  }
  private issueSession(credentials: AuthCredentials, label?: string, method?: "github"): IssuedToken {
    const token = this.passkeys.token(32), now = Date.now();
    this.db.createSession(token, now, now + this.settings.sessionTtlMs, label, method);
    if (credentials.deviceLabel) this.db.recordActivity(token, now, credentials.deviceLabel);
    return { value: token, maxAge: Math.floor(this.settings.sessionTtlMs / 1000) };
  }
  logout(credentials: AuthCredentials): void {
    if (!credentials.sessionToken) return;
    this.db.deleteSession(credentials.sessionToken);
    this.db.ceremony?.({ action: "clear", scope: "passkey", tokens: [credentials.sessionToken] });
    for (const [id, entry] of this.challenges) if (entry.sessionToken === credentials.sessionToken) this.challenges.delete(id);
  }
  private revokeSessions(): void {
    this.db.revokeSessions();
    this.db.ceremony?.({ action: "clear", scope: "passkey" });
    this.challenges.clear();
  }
  private activeSessions() {
    const now = Date.now();
    return this.db.listSessions(now, now - this.settings.sessionTtlMs);
  }
  private nativeDevices(credentials: AuthCredentials, action?: DeviceAction) {
    const result = credentials.sessionToken && this.db.devices?.(credentials.sessionToken, this.settings.sessionTtlMs, action);
    if (!result) throw new ApplicationError("unauthorized", "Sign in again to continue");
    if (result.revoked.length) {
      this.db.ceremony?.({ action: "clear", scope: "passkey", tokens: result.revoked });
      const removed = new Set(result.revoked);
      for (const [id, entry] of this.challenges) if (entry.sessionToken && removed.has(entry.sessionToken)) this.challenges.delete(id);
    }
    return result.devices;
  }
  listDevices(credentials: AuthCredentials): SignedInDevice[] {
    if (this.db.devices) return this.nativeDevices(credentials);
    const token = this.requireSession(credentials);
    return this.activeSessions().map(({ id, label, token: owner, createdAt, lastActiveAt }) => ({
      id, label: label ?? "Unknown device", current: token === owner, createdAt, lastActiveAt,
    })).sort((a, b) => Number(b.current) - Number(a.current));
  }
  revokeDevices(credentials: AuthCredentials, authorization: string, action: DeviceAction): SignedInDevice[] {
    return this.db.transaction(() => {
      this.takeAuthorization(credentials, authorization, action);
      if (this.db.devices) return this.nativeDevices(credentials, action);
      for (const session of this.activeSessions()) {
        if (session.token === credentials.sessionToken) continue;
        if (action === "revoke-others" || action === `revoke-device:${session.id}`) {
          this.logout({ sessionToken: session.token });
        }
      }
      return this.listDevices(credentials);
    });
  }
  logoutAll(credentials: AuthCredentials, authorization: string): void {
    this.db.transaction(() => {
      this.takeAuthorization(credentials, authorization, "revoke-sessions");
      this.revokeSessions();
    });
  }
  listPasskeys(credentials: AuthCredentials) {
    this.requireSession(credentials);
    return this.db.listCredentials().map(({ credentialId, label, createdAt, lastUsedAt }) => ({ credentialId, label: label ?? null, createdAt, lastUsedAt: lastUsedAt ?? null }));
  }
  removePasskey(credentials: AuthCredentials, authorization: string, credentialId: string): void {
    this.db.transaction(() => {
      const grant = this.takeAuthorization(credentials, authorization, "remove-passkey");
      if (grant.credentialId === credentialId) throw new ApplicationError("forbidden", "Use a different passkey to authorize removing this one");
      if (!this.db.deleteCredential(credentialId)) throw new ApplicationError("not_found", "Passkey not found");
      this.revokeSessions();
    });
  }

  private putChallenge(entry: ChallengeEntry): string {
    const now = Date.now();
    for (const [id, value] of this.challenges) if (value.expiresAt <= now) this.challenges.delete(id);
    while (this.challenges.size >= MAX_CHALLENGES) this.challenges.delete(this.challenges.keys().next().value!);
    const id = this.passkeys.token(18);
    const issued = { ...entry, epoch: entry.epoch ?? this.generation };
    if (this.db.ceremony) this.db.ceremony({ action: "put", scope: "passkey", key: id, entry: issued });
    else this.challenges.set(id, issued);
    return id;
  }
  private takeChallenge(credentials: AuthCredentials, kind: ChallengeEntry["kind"]): ChallengeEntry {
    const id = credentials.challengeId;
    const entry = !id ? undefined : this.db.ceremony
      ? this.db.ceremony({ action: "take", scope: "passkey", key: id }) as ChallengeEntry | undefined
      : this.challenges.get(id);
    if (id) this.challenges.delete(id);
    if (!entry || entry.kind !== kind || entry.epoch !== this.generation || entry.expiresAt <= Date.now()) throw new ApplicationError("bad_request", "challenge expired — restart the passkey flow");
    return entry;
  }
  private challengeToken(id: string): IssuedToken { return { value: id, maxAge: CHALLENGE_TTL_MS / 1000 }; }
  private takeAuthorization(credentials: AuthCredentials, authorization: string, action: AuthAction): ChallengeEntry {
    const token = this.requireSession(credentials);
    const grant = this.takeChallenge({ challengeId: authorization }, "grant");
    if (grant.sessionToken !== token || grant.action !== action) throw new ApplicationError("forbidden", "Verify your passkey again for this action");
    return grant;
  }
  async beginReauthentication(credentials: AuthCredentials, action: AuthAction) {
    const sessionToken = this.requireSession(credentials);
    const options = await this.passkeys.authenticationOptions(this.settings);
    this.requireSession(credentials);
    const id = this.putChallenge({ challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS, kind: "reauth", sessionToken, action });
    return { options, challenge: this.challengeToken(id) };
  }
  async finishReauthentication(credentials: AuthCredentials, response: AuthenticationResponse) {
    const sessionToken = this.requireSession(credentials), entry = this.takeChallenge(credentials, "reauth");
    if (entry.sessionToken !== sessionToken) throw new ApplicationError("forbidden", "Passkey verification belongs to another session");
    const credential = await this.verifyAssertion(response, entry.challenge);
    this.requireSession(credentials);
    const authorization = this.putChallenge({ ...entry, kind: "grant", credentialId: credential.credentialId, expiresAt: Date.now() + CHALLENGE_TTL_MS });
    return { authorization };
  }

  /** A host grant bootstraps enrollment; an existing session needs a fresh action grant. */
  async beginRegistration(credentials: AuthCredentials, enrollToken?: string, authorization?: string): Promise<{ options: RegistrationOptions; challenge: IssuedToken }> {
    let sessionToken: string | undefined;
    if (enrollToken) {
      const grant = this.db.getEnrollToken(enrollToken, Date.now());
      if (!grant) throw new ApplicationError("forbidden", "Enrollment link is invalid or expired");
      sessionToken = grant.sessionToken;
      if (sessionToken && !this.sessionValid(sessionToken)) throw new ApplicationError("forbidden", "Enrollment link has been revoked");
    } else {
      this.takeAuthorization(credentials, authorization ?? "", "enroll");
      sessionToken = credentials.sessionToken;
    }
    const options = await this.passkeys.registrationOptions(this.settings, this.db.listCredentials());
    if (sessionToken && !this.sessionValid(sessionToken)) throw new ApplicationError("forbidden", "Enrollment authorization has been revoked");
    const id = this.putChallenge({ challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS, kind: "reg", enrollToken, sessionToken });
    return { options, challenge: this.challengeToken(id) };
  }
  async finishRegistration(credentials: AuthCredentials, response: RegistrationResponse, label?: string): Promise<{ session: IssuedToken }> {
    const entry = this.takeChallenge(credentials, "reg"), generation = entry.epoch;
    const authorized = () => {
      if (generation !== this.generation || (entry.sessionToken && (!this.sessionValid(entry.sessionToken) || (!entry.enrollToken && credentials.sessionToken !== entry.sessionToken)))) {
        throw new ApplicationError("forbidden", "Enrollment authorization has been revoked");
      }
    };
    authorized();
    const credential = await this.passkeys.verifyRegistration(this.settings, response, entry.challenge);
    if (!credential) throw new ApplicationError("bad_request", "passkey registration could not be verified");
    const session = this.db.transaction(() => {
      authorized();
      if (entry.enrollToken && !this.db.consumeEnrollToken(entry.enrollToken, Date.now())) throw new ApplicationError("bad_request", "enroll token already used or expired");
      const now = Date.now();
      this.db.insertCredential({ ...credential, label: label?.slice(0, 64) || null, createdAt: now, lastUsedAt: now });
      if (credentials.sessionToken) this.logout(credentials);
      return this.issueSession(credentials, label);
    });
    return { session };
  }
  async beginAuthentication(): Promise<{ options: AuthenticationOptions; challenge: IssuedToken }> {
    const options = await this.passkeys.authenticationOptions(this.settings);
    const id = this.putChallenge({ challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS, kind: "auth" });
    return { options, challenge: this.challengeToken(id) };
  }
  private async verifyAssertion(response: AuthenticationResponse, challenge: string) {
    const cred = this.db.getCredential(response.id), generation = this.generation;
    if (!cred) throw new ApplicationError("bad_request", "unknown passkey");
    const counter = await this.passkeys.verifyAuthentication(this.settings, response, challenge, cred);
    if (counter === undefined) throw new ApplicationError("unauthorized", "passkey assertion failed");
    this.db.transaction(() => {
      const current = this.db.getCredential(response.id);
      if (generation !== this.generation || !current || current.counter !== cred.counter) throw new ApplicationError("unauthorized", "Passkey changed — sign in again");
      this.db.bumpCredentialCounter(cred.credentialId, counter, Date.now());
    });
    return cred;
  }
  async finishAuthentication(credentials: AuthCredentials, response: AuthenticationResponse): Promise<{ session: IssuedToken }> {
    const entry = this.takeChallenge(credentials, "auth"), generation = entry.epoch;
    const cred = await this.verifyAssertion(response, entry.challenge);
    return this.db.transaction(() => {
      if (generation !== this.generation) throw new ApplicationError("unauthorized", "Sign in again to continue");
      this.logout(credentials);
      return { session: this.issueSession(credentials, cred.label ?? undefined) };
    });
  }
  /** Host-only recovery: no browser session can call this unguarded capability. */
  mintEnrollToken(): { token: string; expiresAt: number } { return this.createEnrollToken(); }
  private createEnrollToken(sessionToken?: string) {
    const token = this.passkeys.token(24), expiresAt = Date.now() + 15 * 60 * 1000;
    this.db.createEnrollToken(token, expiresAt, sessionToken);
    return { token, expiresAt };
  }
  authorizeEnrollment(credentials: AuthCredentials, authorization: string) {
    return this.db.transaction(() => {
      this.takeAuthorization(credentials, authorization, "enroll");
      return this.createEnrollToken(credentials.sessionToken);
    });
  }
}
