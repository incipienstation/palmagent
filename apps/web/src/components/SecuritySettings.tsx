import { Fingerprint, Link, LogIn, LogOut, Monitor, Smartphone, Tablet } from "lucide-react";
import { Pending, Spinner } from "@/components/ui/spinner";
import { useEffect, useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { compactActivityTime } from "../format";
import type { AuthAction, SignedInDevice } from "@palmagent/shared";
import { useSecurityOperations } from "../hooks/remote-operations";
import { authErrorMessage } from "../auth/AuthScreen";
import { useUpdateBlocker } from "../update-state";
import { Button } from "@/components/ui/button";
import { FieldContent } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SettingsAction, SettingsCard, SettingsDetail, SettingsField, SettingsGroup, SettingsPanel } from "./SettingsLayout";

type Passkey = Awaited<ReturnType<ReturnType<typeof useSecurityOperations>["passkeys"]>>[number];
type Confirmation = { action: "revoke-others" } | { action: `revoke-device:${string}`; device: SignedInDevice } | { action: "remove-passkey"; passkey: Passkey };

export function SecuritySettings() {
  const operations = useSecurityOperations();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [devices, setDevices] = useState<SignedInDevice[]>();
  const [github, setGithub] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [link, setLink] = useState<{ url: string; expiresAt: number }>();
  const [copied, setCopied] = useState(false);
  useUpdateBlocker(busy);
  useEffect(() => {
    let alive = true;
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
    }).catch(error => { if (alive) setError(authErrorMessage(error)); });
    return () => { alive = false; };
  }, [operations]);
  useEffect(() => {
    if (!enabled || !passkeys || confirmation) return;
    let alive = true;
    const refresh = async () => {
      try {
        const list = await operations.devices();
        if (alive) setDevices(list);
      } catch (error) {
        if (alive) setError(authErrorMessage(error));
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.removeEventListener("focus", refresh); };
  }, [enabled, passkeys, confirmation, operations]);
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
    setLink(undefined); setCopied(false);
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
  const canRevoke = !!passkeys?.length;
  const selected = confirmation && "device" in confirmation ? confirmation.device : undefined;
  if (!enabled) return <p className="text-sm text-muted-foreground">Enable sign-in to manage passkeys and devices.</p>;
  return <SettingsPanel aria-label="Security settings">
    {github && <SettingsGroup label="Sign-in methods">
      <SettingsCard><SettingsField icon={LogIn}>
        <span className="flex-1">GitHub login</span>
        <SettingsDetail>Enabled</SettingsDetail>
      </SettingsField></SettingsCard>
      <p className="px-3 text-sm text-muted-foreground">Manage login methods on the installation host.</p>
    </SettingsGroup>}
    {!(github && passkeys?.length === 0) &&
      <SettingsGroup label="Passkeys">
        <SettingsCard>
          {!passkeys && !error && <p role="status" className="py-3"><Pending>Loading passkeys…</Pending></p>}
          {passkeys?.map(passkey => <div key={passkey.credentialId}>
            <SettingsField icon={Fingerprint}>
              <FieldContent>
                <span>{passkey.label || "Passkey"}</span>
                <span className="text-xs text-muted-foreground">Added {new Date(passkey.createdAt).toLocaleDateString()}</span>
              </FieldContent>
              <Button variant="outline" size="sm" disabled={busy || passkeys.length < 2}
                aria-label={`Remove ${passkey.label || "passkey"}`} onClick={() => { setError(undefined); setConfirmation({ action: "remove-passkey", passkey }); }}>Remove</Button>
            </SettingsField>
            <Separator />
          </div>)}
          <SettingsAction icon={Link} showChevron={false} disabled={busy} onClick={() => void run(createLink)}>
            Create enrollment link
          </SettingsAction>
          {link && <div className="flex flex-col gap-2 pb-3">
            <p className="text-xs text-muted-foreground">This link grants account access once, for 15 minutes. Share it only with your own device.</p>
            <a className="break-all text-sm underline" href={link.url}>{link.url}</a>
            <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setError("Couldn't copy the link. Select and copy it instead."))}>{copied ? "Copied" : "Copy link"}</Button>
          </div>}
        </SettingsCard>
        {passkeys?.length === 1 && <p className="px-3 text-xs text-muted-foreground">Add another passkey before removing your last one.</p>}
        <p className="px-3 text-sm text-muted-foreground">Verify your passkey to change access. Sign-in requires your device PIN or biometrics.</p>
      </SettingsGroup>
    }
    <SettingsGroup label="Devices">
      <SettingsCard divided>
        {!devices && !error && <p role="status" className="py-3"><Pending>Loading devices…</Pending></p>}
        {devices?.map(device => {
          const icon = /^(Android|iPhone)/.test(device.label) ? Smartphone : device.label.startsWith("iPad") ? Tablet : Monitor;
          const signedIn = new Date(device.createdAt).toLocaleString();
          return <SettingsField icon={icon} key={device.id}>
            <FieldContent>
              <span>{device.label}</span>
              {device.current ? <span className="text-xs font-medium text-success">This device</span> :
                <span className="text-xs text-muted-foreground" title={`Signed in ${signedIn}`}>
                  {device.lastActiveAt ? `Last active ${compactActivityTime(device.lastActiveAt, { ago: true })}` : `Signed in ${signedIn}`}
                </span>}
            </FieldContent>
            {!device.current && canRevoke && <Button variant="outline" size="sm" disabled={busy}
              aria-label={`Sign out ${device.label}, signed in ${signedIn}`}
              onClick={() => { setError(undefined); setConfirmation({ action: `revoke-device:${device.id}`, device }); }}>Sign out</Button>}
          </SettingsField>;
        })}
        {canRevoke && devices && devices.length > 1 &&
          <SettingsAction icon={LogOut} showChevron={false} className="text-destructive" disabled={busy}
            onClick={() => { setError(undefined); setConfirmation({ action: "revoke-others" }); }}>Sign out all other devices</SettingsAction>}
      </SettingsCard>
      {github && passkeys?.length === 0 && <p className="px-3 text-sm text-muted-foreground">To sign out all devices, run <code>palmagent auth logout-all</code> on the installation host.</p>}
    </SettingsGroup>
    {busy && !confirmation && <p role="status" className="text-sm"><Pending>Waiting for passkey verification…</Pending></p>}
    {error && !confirmation && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <AlertDialog open={!!confirmation} onOpenChange={open => { if (!open && !busy) setConfirmation(undefined); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation?.action === "remove-passkey" ? "Remove this passkey?" : selected ? `Sign out ${selected.label}?` : "Sign out all other devices?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirmation?.action === "remove-passkey"
              ? "Verify with a different passkey. This removes the selected passkey, signs out every device including this one, and invalidates unused enrollment links."
              : <>{selected && `Signed in ${new Date(selected.createdAt).toLocaleString()}. `}Verify your passkey to sign out {selected ? "this session" : "all other sessions"}. You’ll stay signed in here.</>}
            {" "}Running tasks continue.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={event => { event.preventDefault(); void run(confirm); }}>{busy && <Spinner />}Verify and continue</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </SettingsPanel>;
}
