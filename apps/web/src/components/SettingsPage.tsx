import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Activity, ArrowLeft, ArrowUpCircle, AudioLines, ChevronRight, CornerDownLeft, FolderSearch, Gamepad2, GitBranch, LogOut, ShieldCheck, SunMoon, type LucideIcon } from "lucide-react";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Pending, Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useSignOut } from "../auth/useSignOut";
import { useBackLayer } from "../hooks/useBackLayer";
import type { ConnState } from "../hooks/useInbox";
import { useTelemetrySettings } from "../hooks/useTelemetrySettings";
import { useArcadeMode } from "../ArcadeModeProvider";
import { useSendShortcut } from "../SendShortcutProvider";
import { useShakeToDictate } from "../ShakeToDictateProvider";
import { useTheme } from "../ThemeProvider";
import { useUpdateState } from "../update-state";
import { PushToggle } from "./PushToggle";
import { RepoSettings } from "./RepoSettings";
import { SecuritySettings } from "./SecuritySettings";
import { SettingsCard, SettingsField, SettingsGroup, SettingsPanel } from "./SettingsLayout";
import { SpaceSettings } from "./SpaceSettings";
import { TelemetrySettings } from "./TelemetrySettings";
import { UpdateSettings } from "./UpdateSettings";

const titles = {
  general: "Settings", security: "Security", spaces: "Repository search paths",
  "base-branches": "Space settings", updates: "Updates", metrics: "Performance metrics",
} as const;
type Section = keyof typeof titles;

export function SettingsPage({ conn, open, onOpenChange, onCloseAutoFocus }: {
  conn?: ConnState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [section, setSection] = useUpdateState<Section>("settings:section", "general");
  const title = useRef<HTMLHeadingElement>(null);
  const links = useRef<Partial<Record<Section, HTMLButtonElement | null>>>({});
  const previous = useRef(section);
  const home = section === "general";
  useBackLayer(open && !home, () => setSection("general"), 150);
  useLayoutEffect(() => {
    if (open && previous.current !== section) {
      const focus = home ? links.current[previous.current] : title.current;
      focus?.focus({ preventScroll: true });
    }
    previous.current = section;
  }, [home, open, section]);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent layout="page" showClose={false} aria-describedby={undefined} onCloseAutoFocus={onCloseAutoFocus}
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}
      onEscapeKeyDown={event => { if (!home) { event.preventDefault(); setSection("general"); } }}>
      <header className="mx-auto grid w-full max-w-xl shrink-0 grid-cols-[2.75rem_1fr_2.75rem] items-center px-3 pt-[var(--safe-top)]">
        <IconButton aria-label={home ? "Close settings" : "Back to settings"} onClick={() => home ? onOpenChange(false) : setSection("general")}><ArrowLeft /></IconButton>
        <DialogTitle ref={title} tabIndex={-1} className="py-4 text-center text-lg font-semibold outline-none">{titles[section]}</DialogTitle>
      </header>
      <SettingsPanels section={section} conn={conn} link={(key, Icon, value) =>
        <Button ref={node => { links.current[key] = node; }} variant="ghost" size="navigation" aria-label={titles[key]}
          onClick={() => setSection(key)} className="gap-3 px-0 font-normal">
          <Icon className="size-5" /><span className="min-w-0 flex-1 text-left">{titles[key]}</span>
          {value && <span className="text-sm text-muted-foreground">{value}</span>}<ChevronRight className="text-muted-foreground" />
        </Button>} />
    </DialogContent>
  </Dialog>;
}

// Retain each scroll viewport in checkpoint order and keep editable panels mounted between visits.
function Pane({ active, children }: { active: boolean; children: ReactNode }) {
  return <ScrollArea data-slot="settings-scroll" hidden={!active} className={cn("flex-1", !active && "hidden")}
    contentClassName="mx-auto w-full max-w-xl px-4 pt-1 pb-[calc(1.5rem+var(--safe-bottom))]">{children}</ScrollArea>;
}

function SettingsPanels({ section, link, conn }: {
  section: Section; conn?: ConnState; link: (section: Section, icon: LucideIcon, value?: string) => ReactNode;
}) {
  const { theme, setTheme } = useTheme();
  const { shortcut, setShortcut } = useSendShortcut();
  const { enabled, setEnabled } = useArcadeMode();
  const shake = useShakeToDictate();
  const { signingOut, signOut } = useSignOut();
  const metrics = useTelemetrySettings();
  const arcadeId = useId();
  const shakeId = useId();
  const sharing = metrics.status;
  return <>
    <Pane active={section === "general"}>
      <SettingsPanel aria-label="General settings" className="gap-5">
        <SettingsGroup label="Account"><SettingsCard>{link("security", ShieldCheck)}</SettingsCard></SettingsGroup>
        <SettingsGroup label="On this device">
          <SettingsCard>
            <PreferenceSelect label="Appearance" icon={SunMoon} value={theme} options={{ system: "System", light: "Light", dark: "Dark" }} onChange={setTheme} />
            <Separator />
            <PreferenceSelect label="Send message with" icon={CornerDownLeft} value={shortcut} options={{ "modifier-enter": "Cmd/Ctrl + Enter", enter: "Enter" }} onChange={setShortcut}>
              Send <span className="sr-only">message </span>with
            </PreferenceSelect>
            <PushToggle />
          </SettingsCard>
        </SettingsGroup>
        <SettingsGroup label="Installation">
          <SettingsCard>
            {link("base-branches", GitBranch)}<Separator />
            {link("spaces", FolderSearch)}<Separator />
            {link("updates", ArrowUpCircle)}<Separator />
            {link("metrics", Activity, sharing?.available ? (sharing.pendingDisclosure ? "Review" : sharing.enabled ? "On" : "Off") : undefined)}
          </SettingsCard>
        </SettingsGroup>
        <SettingsGroup label="Experimental">
          <SettingsCard>
            <SettingsField>
              <Gamepad2 className="size-5 shrink-0" /><FieldContent>
                <FieldLabel variant="setting" htmlFor={arcadeId}>Arcade mode</FieldLabel>
                <FieldDescription id={arcadeId + "-description"}>Auto-open games</FieldDescription>
              </FieldContent>
              <Switch id={arcadeId} checked={enabled} onCheckedChange={setEnabled} aria-describedby={arcadeId + "-description"} />
            </SettingsField>
            <Separator />
            <SettingsField>
              <AudioLines className="size-5 shrink-0" /><FieldContent>
                <FieldLabel variant="setting" htmlFor={shakeId}>Shake to dictate</FieldLabel>
                <FieldDescription id={shakeId + "-description"}>{shake.enabled ? "Shake again to stop dictation." : "Requires motion and microphone access."}</FieldDescription>
                {shake.error && <p id={shakeId + "-error"} role="status" className="text-xs text-destructive">{shake.error}</p>}
              </FieldContent>
              <Switch id={shakeId} checked={shake.enabled} disabled={shake.status === "requesting"} onCheckedChange={value => void shake.setEnabled(value)}
                aria-describedby={shakeId + "-description" + (shake.error ? " " + shakeId + "-error" : "")} aria-busy={shake.status === "requesting"} />
            </SettingsField>
          </SettingsCard>
        </SettingsGroup>
        <SettingsCard>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button disabled={signingOut} variant="ghost" size="navigation" className="px-0 font-normal text-destructive"><LogOut className="size-5" />{signingOut ? <Pending>Signing out…</Pending> : "Sign out"}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Sign out?</AlertDialogTitle>
                <AlertDialogDescription>You'll need your passkey to sign back in on this device.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Stay</AlertDialogCancel>
                <AlertDialogAction variant="destructive" disabled={signingOut} onClick={signOut}>Sign out</AlertDialogAction></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsCard>
        {conn && <div className="text-center"><ConnLabel conn={conn} /></div>}
      </SettingsPanel>
    </Pane>
    <Pane active={section === "spaces"}><RepoSettings /></Pane>
    <Pane active={section === "base-branches"}><SpaceSettings /></Pane>
    <Pane active={section === "updates"}><UpdateSettings /></Pane>
    <Pane active={section === "security"}>{section === "security" && <SecuritySettings />}</Pane>
    <Pane active={section === "metrics"}><TelemetrySettings {...metrics} /></Pane>
  </>;
}

function PreferenceSelect<T extends string>({ label, icon: Icon, value, options, onChange, children }: {
  label: string; icon: LucideIcon; value: T; options: Record<T, string>; onChange: (value: T) => void; children?: ReactNode;
}) {
  return <Select value={value} onValueChange={key => { if (Object.hasOwn(options, key)) onChange(key as T); }}>
    <SelectTrigger aria-label={label} className="h-12 gap-3 rounded-xl bg-transparent px-0 text-base">
      <Icon className="size-5" /><span className="flex-1 text-left">{children ?? label}</span>
      <span className="text-sm text-muted-foreground"><SelectValue /></span>
    </SelectTrigger>
    <SelectContent><SelectGroup>{Object.keys(options).map(key => <SelectItem key={key} value={key}>{options[key as T]}</SelectItem>)}</SelectGroup></SelectContent>
  </Select>;
}

function ConnLabel({ conn }: { conn: ConnState }) {
  const label = conn === "open" ? "Live" : conn === "connecting" ? "Connecting…" : "Reconnecting…";
  return <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
    {conn === "connecting" ? <Spinner className="size-3" /> : <span aria-hidden="true" className={cn("size-1.5 rounded-full", conn === "open" ? "bg-live" : conn === "reconnecting" ? "motion-safe:animate-pulse bg-amber" : "bg-faint")} />}
    {label}
  </span>;
}
