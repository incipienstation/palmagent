import { randomBytes } from "node:crypto";
import { BRANDING } from "@palmagent/shared";
import { ApplicationError } from "../../../../kernel/errors.js";
import { applicationRequest } from "../../../../platform/ipc/application-runtime.js";
import type { Passkeys, AuthSettings } from "../../application/ports/outbound/passkeys.js";
import type { GitHubOAuth } from "../../application/ports/outbound/github-login.js";

type Command = (request: object) => unknown;

export function nativePasskeys(command: Command): Passkeys {
  function invoke<T>(ceremony: string, settings: AuthSettings, body: object): T {
    const { rpId, rpName, authOrigin: origin } = settings;
    const reply = command({ op: "passkey", ceremony, rpId, rpName, origin, name: BRANDING.displayName, ...body });
    if (reply == null) throw new ApplicationError(ceremony === "assert" ? "unauthorized" : "bad_request", "Passkey user verification failed");
    return reply as T;
  }
  return {
    token: bytes => randomBytes(bytes).toString("base64url"),
    async registrationOptions(settings, existing) {
      return invoke("register", settings, { existing: existing.map(({ credentialId, transports }) => ({ credentialId, transports })) });
    },
    async authenticationOptions(settings) { return invoke("login", settings, {}); },
    async verifyRegistration(settings, response, challenge) { return invoke("attest", settings, { response, challenge }); },
    async verifyAuthentication(settings, response, challenge, credential) { return invoke("assert", settings, { response, challenge, credential }); },
  };
}

export function nativeGitHubOAuth(command: Command, api: { taskApiDir: string }): GitHubOAuth {
  return {
    authorize: (clientId, callback, state, verifier) => command({ op: "authorize", clientId, callback, state, verifier }) as string,
    async identify({ clientId, clientSecret }, callback, code, verifier) {
      const result = await applicationRequest(api, "/v1/github/identify", "POST", { clientId, clientSecret, callback, code, verifier }).catch(() => undefined);
      if (result?.status !== 200) throw new ApplicationError("service_unavailable", "GitHub could not verify this sign-in. Try again.");
      return result.value as { id: string; login: string };
    },
  };
}
