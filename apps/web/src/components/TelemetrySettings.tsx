import { Spinner } from "@/components/ui/spinner";
import { useId, useState } from "react";
import { useTelemetrySettings } from "../hooks/useTelemetrySettings";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import { FieldContent, FieldDescription, FieldLabel } from "./ui/field";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { SettingsCard, SettingsField, SettingsHelp } from "./SettingsLayout";

function SharingDetails() {
  return <SettingsHelp title="What is shared?">
    <p className="mt-2">Aggregated operation timings and outcomes, CPU and memory use, event-loop delay, and database retries.
      Metrics include the component, Node or Rust implementation, release, OS, architecture, and a coarse load bucket.
      App opens are counted separately by device type, OS family, browser family and major version, and viewport width range.</p>
    <p className="mt-2">Aggregate metrics are sent to telemetry.palmagent.dev and retained for up to 180 days.
      No conversations, code, file paths, raw errors, or persistent installation IDs are included.</p>
    <p className="mt-2">Your IP address is processed for connection security and request limits. It is not stored in
      performance metrics or the collection service&apos;s access logs. Cloudflare also processes connection metadata
      under its own policies; the 180-day metric retention does not cover that processing.</p>
    <p className="mt-2">This choice applies to this installation, including retained processes, and survives updates.
      Turning it off stops collection and future uploads and discards queued samples. An upload already received cannot be recalled.</p>
  </SettingsHelp>;
}

export function TelemetryDisclosure() {
  const { status, busy, error, request } = useTelemetrySettings();
  const [dismissed, setDismissed] = useState(false);
  return <Dialog open={!!status?.available && status.pendingDisclosure && !dismissed} onOpenChange={open => { if (!open) setDismissed(true); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Help improve Palmagent performance</DialogTitle>
        <DialogDescription>Share server performance and counts of app opens by device, OS, browser and major version, and viewport width range for up to 180 days.
          You can turn it off now or later in Settings.</DialogDescription>
      </DialogHeader>
      <DialogBody><SharingDetails /></DialogBody>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={() => void request(false)}>Turn off sharing</Button>
        <Button disabled={busy} onClick={() => void request(true)}>Continue with sharing</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function TelemetrySettings({ status, busy, error, request }: ReturnType<typeof useTelemetrySettings>) {
  const id = useId();
  return <SettingsCard>
    <SettingsField>
      <FieldContent>
        <FieldLabel variant="setting" htmlFor={id}>Share performance metrics</FieldLabel>
        <FieldDescription id={`${id}-description`}>
          {status?.pendingDisclosure ? "Review device and performance sharing to continue." : "Server performance and client device categories, kept for up to 180 days."}
        </FieldDescription>
      </FieldContent>
      {status ? <Switch id={id} checked={status.enabled} disabled={busy || !status.available}
        aria-describedby={`${id}-description`} onCheckedChange={enabled => void request(enabled)} /> : !error && <span role="status" aria-label="Loading sharing preference"><Spinner /></span>}
    </SettingsField>
    <div className="flex flex-col gap-2 pb-1">
      <SharingDetails />
      {status?.pendingDisclosure && status.available &&
        <Button variant="outline" disabled={busy} onClick={() => void request(true)}>Continue with sharing</Button>}
      {status && !status.available && <p className="text-xs text-muted-foreground">Sharing is available in signed-in release installations.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {error && <Button variant="outline" disabled={busy} onClick={() => void request()}>Retry</Button>}
    </div>
  </SettingsCard>;
}
