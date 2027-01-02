import type { AuthRepository } from "../../application/ports/outbound/auth-repository.js";
import type { GitHubBindings } from "../../application/ports/outbound/github-login.js";

// Use the same transaction channel for sessions, passkeys and GitHub binding changes.
export function goAuth(request: (command: object) => unknown, transaction: AuthRepository["transaction"]): AuthRepository & GitHubBindings {
  const call = <T>(op: keyof (AuthRepository & GitHubBindings), fields?: object): T =>
    (request({op, ...fields}) ?? undefined) as T;
  return {
    transaction,
    ceremony: command => call("ceremony", command),
    authEpoch: () => call("authEpoch"),
    countCredentials: () => call("countCredentials"),
    getSession: token => call("getSession", {token}),
    sessionStatus: (token, ttl, label) => call("sessionStatus", { token, ttl, label }),
    devices: (token, ttl, action) => call("devices", { token, ttl, action }),
    checkSession: (token, ttl, label) => call("checkSession", {token, ttl, label}),
    recordActivity: (token, now, label) => call("recordActivity", {token, now, label}),
    listSessions: (now, createdAfter) => call("listSessions", {now, createdAfter}),
    deleteSession: token => call("deleteSession", {token}),
    revokeSessions: method => call("revokeSessions", {method}),
    deleteCredential: id => call("deleteCredential", {id}),
    createSession: (token, now, expiresAt, label, method) => call("createSession", {token, now, expiresAt, label, method}),
    getEnrollToken: (token, now) => call("getEnrollToken", {token, now}),
    listCredentials: () => call("listCredentials"),
    consumeEnrollToken: (token, now) => call("consumeEnrollToken", {token, now}),
    insertCredential: credential => call("insertCredential", {credential}),
    getCredential: id => call("getCredential", {id}),
    bumpCredentialCounter: (id, counter, now) => call("bumpCredentialCounter", {id, counter, now}),
    createEnrollToken: (token, expiresAt, sessionToken) => call("createEnrollToken", {token, expiresAt, sessionToken}),
    read: slot => call("read", {slot}),
    save: (slot, binding) => call("save", {slot, binding}),
    clear: slot => call("clear", {slot}),
  };
}
