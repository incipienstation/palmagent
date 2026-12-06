import { Pending } from "@/components/ui/spinner";
import { useId } from "react";
import { Check } from "lucide-react";
import type { UpdateDiscoveryFailure, UpdateReceipt, UpdateSettingsState } from "@palmagent/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { SlidingToggleGroup } from "@/components/ui/toggle-group";
import { SettingsCard, SettingsField, SettingsGroup, SettingsHelp, SettingsPanel } from "./SettingsLayout";
import { useUpdateSettings } from "../hooks/useUpdateSettings";

const unavailable: Record<Exclude<UpdateSettingsState["availability"], "available">, string> = {
  "not-installed": "Update settings become available after Palmagent installation is complete.",
  "source-install": "This development build is updated through its source repository.",
  "installation-mismatch": "This server does not match the registered installation. Ask the installation owner to check setup.",
  "permission-required": "The installation owner needs to enable service-management access before these settings can be changed.",
  "authentication-required": "Sign-in must be enabled before installation settings can be changed from the app.",
  unavailable: "Update settings could not be read. Refresh status or ask the installation owner to check setup.",
};

function discoveryMessage(failure?: UpdateDiscoveryFailure): string {
  if (!failure || failure.source === "unknown") return "Could not check for updates. Check again or use the doctor plugin to investigate.";
  const source = { "codex-plugins": "Codex plugin check", "claude-plugins": "Claude plugin check", registry: "Package registry check", standalone: "Standalone release check", "release-policy": "Release compatibility check" }[failure.source];
  const reasons: Record<UpdateDiscoveryFailure["code"], string> = {
    "command-not-found": "The required command was not found in the server environment.",
    "permission-denied": "Access was denied. Check the installation owner's permissions.",
    timeout: "The check timed out. Try again.",
    "output-limit": "The command returned more data than the check could read.",
    "command-failed": "The command failed. Use the doctor plugin to inspect the installation.",
    network: "The registry could not be reached. Check the connection and try again.",
    "registry-auth": "The registry rejected authentication. Check its access settings.",
    "release-unavailable": "The selected release is not available. Try again later.",
    "invalid-response": "The response could not be read. Check the installed tools with the doctor plugin.",
    "invalid-plugin": "Installed plugin records could not be verified. Use the update plugin to repair them.",
    "incompatible-release": "The available release does not match this channel or would downgrade the application.",
    unknown: "Check again or use the doctor plugin to investigate.",
  };
  return `${source} failed. ${reasons[failure.code]}`;
}

function updateMessage(result: UpdateReceipt): string {
  if (result.status === "failed") return "The last update failed. Automatic updates are paused; use the doctor or update plugin to recover.";
  if (result.status === "applying") return `An update to ${result.targetVersion} started. Further automatic attempts wait for it to finish successfully.`;
  if (result.status === "succeeded") return result.reason === "already-current" ? "Already up to date at the last check." : `Updated to ${result.targetVersion}.`;
  const reasons: Record<string, string> = {
    "tasks-active": "Update postponed while tasks are running or waiting. It will be checked again later.",
    "idle-state-unverified": "Update postponed because Palmagent could not confirm that all tasks were idle.",
    "plugin-preflight-failed": "Palmagent could not verify the plugin setup. Automatic updates can retry on a later visit.",
    "plugin-update-required": "This release needs a matching plugin update. Use the update plugin to continue.",
    "request-failed": "The update could not start. Check again or use the update plugin.",
    "settings-changed": "Update postponed because the update settings changed.",
  };
  return reasons[result.reason] ?? "The last update was postponed. Check the installation before retrying.";
}

export function UpdateSettings({ active }: { active: boolean }) {
  const { status, busy, saving, stale, error, action, reload, install, migrate, change } = useUpdateSettings(active);
  const automaticId = useId();
  const channelId = useId();
  const settings = status?.settings;
  const disabled = Boolean(action) || stale || status?.availability !== "available" || !settings;
  const last = settings?.lastUpdate;
  const discovery = settings?.discovery;
  const pending = settings?.pending;
  const checkedAt = discovery ? new Date(discovery.checkedAt) : null;
  const newer = discovery?.targetVersion && (discovery.targetVersion !== status?.currentVersion || Boolean(discovery.pluginsPending) || discovery.packagePending);
  const paused = last?.status === "failed" || last?.status === "applying";

  const progress = action === "check" ? "Checking…" : action === "install" ? "Requesting update…" : action === "migrate" ? "Preparing migration…" : null;
  const blockedRelease = newer && !discovery?.error && !discovery.eligible;
  const canOfferInstall = newer && discovery.eligible && !discovery.error && !settings?.autoUpdate && !paused && !pending;
  let feedback;
  if (progress) {
    feedback = <Pending>{progress}</Pending>;
  } else if (pending && !paused) {
    feedback = settings.independentExecutions
      ? `Preparing update to ${pending.targetVersion}. Your agent runs continue.`
      : `Update to ${pending.targetVersion} is scheduled. It will start after active tasks finish.`;
  } else if (settings && !paused && last?.status !== "deferred" && !discovery?.error) {
    if (!discovery) feedback = "Not checked yet";
    else if (!newer) feedback = <span className="inline-flex items-center gap-1.5"><Check className="size-4" />Up to date</span>;
    else if (discovery.targetVersion !== status?.currentVersion) feedback = `Version ${discovery.targetVersion} is available.`;
    else feedback = discovery.packagePending ? "Installation update available" : "Plugin updates available";
  }

  if (!status && !error && action !== "check") return <SettingsPanel aria-label="Updates">
    <SettingsCard><SettingsField><p role="status" className="text-sm text-muted-foreground"><Pending>Loading update settings…</Pending></p></SettingsField></SettingsCard>
  </SettingsPanel>;

  return (
    <SettingsPanel aria-label="Updates">
      {error && <Alert variant="destructive">{error}</Alert>}
      <SettingsGroup label="Installation">
        <SettingsCard>
          <SettingsField>
            <span>{stale && status ? "Last seen version" : "Current version"}</span>
            <span className="min-w-0 break-all text-right text-sm text-muted-foreground" data-testid="current-version">
              {status ? status.currentVersion ?? "Development build" : "Unavailable"}
            </span>
          </SettingsField>
          {settings?.distribution && <>
            <Separator />
            <SettingsField>
              <span>Distribution</span>
              <span className="text-sm text-muted-foreground">{settings.distribution === "standalone" ? "Standalone" : "npm"}</span>
            </SettingsField>
            {settings.distribution === "npm" && <div className="flex flex-col gap-2 pb-3">
              <Button variant="outline" disabled={disabled || busy || Boolean(pending) || paused}
                onClick={() => void migrate()}>Move to standalone</Button>
              <p className="text-xs text-muted-foreground">Installs the latest compatible {settings.channel === "preview" ? "Preview" : "Stable"} release. Your data and settings are kept.</p>
            </div>}
          </>}
          <Separator />
          <SettingsField>
            <div role="status" className="min-w-0 text-sm text-muted-foreground">
              {feedback}
            </div>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void reload()}>
              Check again
            </Button>
          </SettingsField>
          {canOfferInstall && <Button className="mb-3" disabled={disabled || busy}
            onClick={() => void install(discovery.targetVersion!)}>Update</Button>}
        </SettingsCard>
      </SettingsGroup>

      {status && status.availability !== "available" && !(stale && error) && <Alert>{unavailable[status.availability]}</Alert>}
      {settings && <>
        {discovery?.error && <Alert variant="warning">{discoveryMessage(discovery.failure)}</Alert>}
        {blockedRelease && <Alert>This release needs a matching operator plugin. Use the update plugin to continue.</Alert>}
        {last && (paused || last.status === "deferred") && <Alert variant={last.status === "failed" ? "warning" : "default"}>{updateMessage(last)}</Alert>}
        <SettingsGroup label="Preferences">
          <SettingsCard>
            <SettingsField data-disabled={disabled}>
              <FieldLabel variant="setting" htmlFor={automaticId}>Automatic updates</FieldLabel>
              <Switch id={automaticId} checked={settings.autoUpdate} disabled={disabled} aria-busy={saving}
                onCheckedChange={(autoUpdate) => void change({ autoUpdate })} />
            </SettingsField>
            <Separator />
            <SettingsField data-disabled={disabled} className="flex-wrap">
              <FieldLabel variant="setting" id={channelId}>Channel</FieldLabel>
              <SlidingToggleGroup
                aria-labelledby={channelId}
                value={settings.channel}
                disabled={disabled}
                aria-busy={saving}
                options={[
                  { value: "stable", label: "Stable" },
                  { value: "preview", label: "Preview" },
                ]}
                onValueChange={(channel) => void change({ channel })}
              />
            </SettingsField>
            <Separator />
            <SettingsHelp title="Update details">
              {last?.pluginActivationPending && <p>Last update included plugins. New agent sessions use the updated plugins.</p>}
              <p>{settings.independentExecutions ? "Automatic updates run when you open the app. Agent runs continue." : "Automatic updates run when you open the app, after active tasks finish."}</p>
              <p>Stable uses stable releases. Preview includes alpha, beta, and release candidates. Changing channel does not install or downgrade immediately.</p>
              {checkedAt && Number.isFinite(checkedAt.getTime()) && <p>Last checked: <time dateTime={discovery!.checkedAt}>{checkedAt.toLocaleString()}</time></p>}
            </SettingsHelp>
          </SettingsCard>
          {saving && <p role="status" className="px-3 text-xs text-muted-foreground"><Pending>Saving preferences…</Pending></p>}
        </SettingsGroup>
      </>}
    </SettingsPanel>
  );
}
