import { useEffect, useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import type { AuthAction, SignedInDevice } from "@palmagent/shared";
import { authErrorMessage } from "@/auth/error";
import { useSecurityOperations } from "@/hooks/remote-operations";
import { useUpdateBlocker } from "@/update-state";

type Passkey = Awaited<ReturnType<ReturnType<typeof useSecurityOperations>["passkeys"]>>[number];
export type Confirmation =
  | { action: "revoke-others" }
  | { action: `revoke-device:${string}`; device: SignedInDevice }
  | { action: "remove-passkey"; passkey: Passkey };

export function useSecuritySettings() {
  const operations = useSecurityOperations();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [devices, setDevices] = useState<SignedInDevice[]>();
  const [github, setGithub] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string>();
  const [keyError, setKeyError] = useState("");
  const [deviceError, setDeviceError] = useState("");
  const [readingKeys, setReadingKeys] = useState(true);
  const [readingDevices, setReadingDevices] = useState(false);
  const [keyAttempt, retryKeys] = useState(0);
  const [deviceAttempt, retryDevices] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [link, setLink] = useState<{ url: string; expiresAt: number }>();
  useUpdateBlocker(busy);
  useEffect(() => {
    let alive = true;
    setReadingKeys(true);
    void operations.me().then(async status => {
      if (!alive) return;
      setEnabled(status.required);
      setGithub(Boolean(status.githubEnabled));
      if (status.required && status.credentialCount === 0) {
        setPasskeys([]);
      } else if (status.required) {
        const keys = await operations.passkeys();
        if (alive) setPasskeys(keys);
      }
      if (alive) setKeyError("");
    }).catch(error => { if (alive) setKeyError(authErrorMessage(error)); })
      .finally(() => { if (alive) setReadingKeys(false); });
    return () => { alive = false; };
  }, [operations, keyAttempt]);
  useEffect(() => {
    if (!enabled || !passkeys || confirmation) return;
    let alive = true;
    let reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      setReadingDevices(true);
      try {
        const list = await operations.devices();
        if (alive) { setDevices(list); setDeviceError(""); }
      } catch (error) {
        if (alive) setDeviceError(authErrorMessage(error));
      } finally {
        reading = false;
        if (alive) setReadingDevices(false);
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.removeEventListener("focus", refresh); };
  }, [enabled, passkeys, confirmation, operations, deviceAttempt]);
  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => setLink(undefined), Math.max(0, link.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [link]);

  async function authorize(action: AuthAction) {
    const options = await operations.reauthenticateOptions(action);
    const assertion = await startAuthentication({ optionsJSON: options });
    return (await operations.reauthenticateVerify(assertion)).authorization;
  }
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(undefined);
    try { await action(); }
    catch (error) { setError(authErrorMessage(error)); }
    finally { pending.current = false; setBusy(false); }
  }
  async function createLink() {
    setLink(undefined);
    const grant = await operations.enrollToken(await authorize("enroll"));
    setLink({ url: `${window.location.origin}/#/enroll/${grant.token}`, expiresAt: grant.expiresAt });
  }
  async function confirm() {
    if (!confirmation) return;
    const authorization = await authorize(confirmation.action);
    if (confirmation.action === "remove-passkey") {
      await operations.removePasskey(authorization, confirmation.passkey.credentialId);
      window.location.reload();
    } else {
      setDevices(await operations.revokeDevices(authorization, confirmation.action));
      setConfirmation(undefined);
    }
  }
  function requestConfirmation(request: Confirmation) {
    setError(undefined);
    setConfirmation(request);
  }
  return {
    enabled, github, busy, error, link, confirmation, requestConfirmation,
    keys: { data: passkeys, pending: readingKeys, error: keyError, retry: () => retryKeys(n => n + 1) },
    devices: { data: devices, pending: readingDevices, error: deviceError, retry: () => retryDevices(n => n + 1) },
    createLink: () => run(createLink),
    confirm: () => run(confirm),
    cancel: () => { if (!busy) setConfirmation(undefined); },
  };
}
