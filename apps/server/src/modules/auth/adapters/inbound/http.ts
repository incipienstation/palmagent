import { deviceLabel } from "../../../../platform/http/device-label.js";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { GitHubLoginStartSchema, AuthenticationSchema, RegistrationSchema, RegisterOptionsSchema, ReauthenticationOptionsSchema, AuthorizationSchema, RevokeDevicesSchema, RemovePasskeySchema } from "@palmagent/shared/requests";
import type { AuthCredentials, IssuedToken } from "../../domain/session.js";
const CHALLENGE_COOKIE_NAME = "wa_chal";
import { jsonBody } from "../../../../platform/http/input.js";
import type { HttpDependencies } from "./http-dependencies.js";

export function authCredentials(c: Context, cookieName: string): AuthCredentials {
  return { deviceLabel: deviceLabel(c.req.header("user-agent")), sessionToken: getCookie(c, cookieName), challengeId: getCookie(c, CHALLENGE_COOKIE_NAME) };
}
function applyToken(c: Context, name: string, token: IssuedToken) {
  setCookie(c, name, token.value, { path: "/", httpOnly: true, secure: true, sameSite: "Lax", maxAge: token.maxAge });
}
export function authRoutes({ auth, config }: Pick<HttpDependencies, "auth" | "config">) {
  const app = new Hono();
  const credentials = (c: Context) => authCredentials(c, config.cookieName);
  return app
    .get("/me", (c) => c.json(auth.status(credentials(c)), 200))
    .post("/github/start", jsonBody(GitHubLoginStartSchema), c => {
      const { setupKey, returnHash } = c.req.valid("json");
      const start = auth.beginGitHub(setupKey, returnHash ?? "#/");
      applyToken(c, "__Host-pa_github", start.cookie);
      c.header("Cache-Control", "no-store");
      return c.json({ url: start.url }, 200);
    })
    .get("/github/callback", async c => {
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer");
      try {
        const result = await auth.finishGitHub(credentials(c), getCookie(c, "__Host-pa_github") ?? "",
          c.req.query("state") ?? "", c.req.query("code") ?? "");
        applyToken(c, "__Host-pa_github", { value: "", maxAge: 0 });
        if (result.session) applyToken(c, config.cookieName, result.session);
        return c.redirect(result.location, 303);
      } catch {
        return c.redirect("/#/github-failed", 303);
      }
    })
    .post("/login/options", async (c) => {
      const result = await auth.beginAuthentication();
      applyToken(c, CHALLENGE_COOKIE_NAME, result.challenge);
      return c.json(result.options, 200);
    })
    .post("/login/verify", jsonBody(AuthenticationSchema), async (c) => {
      const result = await auth.finishAuthentication(credentials(c), c.req.valid("json"));
      applyToken(c, config.cookieName, result.session);
      applyToken(c, CHALLENGE_COOKIE_NAME, { value: "", maxAge: 0 });
      return c.json({ ok: true }, 200);
    })
    .post("/register/options", jsonBody(RegisterOptionsSchema), async (c) => {
      const input = c.req.valid("json");
      const result = await auth.beginRegistration(credentials(c), input.token || undefined, input.authorization);
      applyToken(c, CHALLENGE_COOKIE_NAME, result.challenge);
      return c.json(result.options, 200);
    })
    .post("/register/verify", jsonBody(RegistrationSchema), async (c) => {
      const input = c.req.valid("json");
      const result = await auth.finishRegistration(credentials(c), input.response, input.label || undefined);
      applyToken(c, config.cookieName, result.session);
      applyToken(c, CHALLENGE_COOKIE_NAME, { value: "", maxAge: 0 });
      return c.json({ ok: true }, 201);
    })
    .post("/logout", (c) => {
      auth.logout(credentials(c));
      applyToken(c, config.cookieName, { value: "", maxAge: 0 });
      return c.json({ ok: true }, 200);
    })
    .post("/reauthenticate/options", jsonBody(ReauthenticationOptionsSchema), async c => {
      const result = await auth.beginReauthentication(credentials(c), c.req.valid("json").action);
      applyToken(c, CHALLENGE_COOKIE_NAME, result.challenge);
      return c.json(result.options, 200);
    })
    .post("/reauthenticate/verify", jsonBody(AuthenticationSchema), async c => {
      const result = await auth.finishReauthentication(credentials(c), c.req.valid("json"));
      applyToken(c, CHALLENGE_COOKIE_NAME, { value: "", maxAge: 0 });
      return c.json(result, 200);
    })
    .post("/enroll-token", jsonBody(AuthorizationSchema), c => c.json(auth.authorizeEnrollment(credentials(c), c.req.valid("json").authorization), 201))
    .get("/passkeys", c => c.json({ passkeys: auth.listPasskeys(credentials(c)) }, 200))
    .post("/passkeys/remove", jsonBody(RemovePasskeySchema), c => {
      const input = c.req.valid("json");
      auth.removePasskey(credentials(c), input.authorization, input.credentialId);
      applyToken(c, config.cookieName, { value: "", maxAge: 0 });
      return c.json({ ok: true }, 200);
    })
    .get("/devices", c => c.json({ devices: auth.listDevices(credentials(c)) }, 200))
    .post("/devices/revoke", jsonBody(RevokeDevicesSchema), c => {
      const { authorization, action } = c.req.valid("json");
      return c.json({ devices: auth.revokeDevices(credentials(c), authorization, action) }, 200);
    })
    .post("/logout-all", jsonBody(AuthorizationSchema), c => {
      auth.logoutAll(credentials(c), c.req.valid("json").authorization);
      applyToken(c, config.cookieName, { value: "", maxAge: 0 });
      return c.json({ ok: true }, 200);
    });
}
