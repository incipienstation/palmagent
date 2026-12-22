import { ActionFeedback, Feedback } from "@/design-system/patterns/Feedback";
import { FormField } from "./ui/field";
import { Pending } from "@/components/ui/spinner";
import { useId } from "react";
import type { RepoSettingsChange } from "@palmagent/shared";
import { RefreshCw, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { SettingsCard, SettingsField, SettingsHelp, SettingsPanel } from "./SettingsLayout";
import { useRepoSettings } from "../hooks/useRepoSettings";
import { useActionState } from "../action-state";

export function RepoSettings() {
  const id = useId();
  const { status, busy, error, stale, notice, adding, request: mutate } = useRepoSettings();
  const [path, setPath] = useActionState("settings:repo-path", "");
  async function request(change?: RepoSettingsChange) {
    if (await mutate(change) && change?.action === "add") setPath("");
  }
  const disabled = busy || stale || !status?.writable;

  return (
    <SettingsPanel aria-label="Repository search paths">
      {error && <div id={id + "-error"}><Feedback state="error" title={stale && status ? "Showing saved paths" : undefined}>{error}</Feedback></div>}
      {!status && !error && busy && <Skeleton className="h-20 w-full" aria-label="Loading search paths" />}
      <SettingsCard>
        <SettingsField>
          <h3>{status?.source === "installation" ? "Default folders" : "Search folders"}</h3>
          <Button variant="ghost" size="icon-lg" disabled={busy} pending={busy && !adding.length && !!status} aria-label="Refresh paths" title="Refresh paths" onClick={() => void request()}>
            <RefreshCw />
          </Button>
        </SettingsField>
        {status && <>
          {!status.writable && <Alert>Sign-in must be enabled to change search paths in the app. The installation owner can use the settings CLI.</Alert>}
          {status.repoRoots.length === 0 && <p className="pb-3 text-xs text-muted-foreground">Automatic search is off.</p>}
          {status.repoRoots.length > 0 && <ul className="flex flex-col">
            {status.repoRoots.map((root) => <li key={root}>
              <Separator />
              <SettingsField>
                <span className="min-w-0 flex-1 break-all font-mono text-xs">{root}</span>
                <Button variant="ghost" size="icon-lg" disabled={disabled} aria-label={`Remove ${root}`}
                  onClick={() => void request({ action: "remove", paths: [root] })}><X /></Button>
              </SettingsField>
            </li>)}
          </ul>}
          {adding.map(root => <p key={root} role="status" className="break-all py-2 text-xs text-muted-foreground"><Pending>{root} · Adding…</Pending></p>)}
        </>}
      </SettingsCard>
      {status && <>
        <form onSubmit={(event) => { event.preventDefault(); if (!disabled && path.trim()) void request({ action: "add", paths: [path] }); }}>
          <SettingsCard>
            <FormField variant="settings" label="Add search folder" id={`${id}-path`} disabled={disabled}
              action={<Button type="submit" variant="outline" pending={!!adding.length} disabled={disabled || !path.trim()} aria-label="Add folder">Add</Button>}>
              <Input value={path} onChange={event => { setPath(event.target.value); }}
                aria-invalid={!!error && !stale} aria-describedby={error ? id + "-error" : undefined}
                placeholder="/srv/repos" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </FormField>
          </SettingsCard>
        </form>
        {status.source === "saved" && <Button variant="ghost" disabled={disabled} className="self-start"
          onClick={() => void request({ action: "reset" })}>Use installation defaults</Button>}
      </>}
      <ActionFeedback pending={busy} success={notice} className="text-xs" />
      <SettingsHelp title="Search details">
        <p>Search folders apply to all devices. Removing them keeps registered Spaces.</p>
        <p>Use an absolute path or ~/ for the server user's home.</p>
      </SettingsHelp>
    </SettingsPanel>
  );
}
