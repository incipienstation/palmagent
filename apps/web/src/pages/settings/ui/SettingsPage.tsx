import { PageBody } from "@/shared/ui/patterns/Page";
import { usePinkyPreference } from "@/pinky-preference";
import { VoiceAccountSetting } from "@/design-system/product/VoiceAccountSetting";
import { CodingAccounts } from "./CodingAccounts";
import { useListDetailNavigation } from "@/shared/ui/patterns/ListDetail";
import { useId, type ReactNode } from "react";
import { Activity, ArrowUpCircle, UsersRound, Sparkles, AudioLines, CornerDownLeft, FolderSearch, Gamepad2, GitBranch, LogOut, ShieldCheck, SunMoon, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { ConfirmDialog } from "@/shared/ui/patterns/ConfirmDialog";
import { SelectItem } from "@/shared/ui/select";
import { Pending } from "@/shared/ui/spinner";
import { useSignOut } from "@/auth/useSignOut";
import { useBackLayer } from "@/shared/ui/interaction/useBackLayer";
import { useTaskAccounts } from "@/hooks/useTaskAccounts";
import { useTelemetrySettings } from "../model/useTelemetrySettings";
import { useArcadeMode } from "@/ArcadeModeProvider";
import { useSendShortcut } from "@/SendShortcutProvider";
import { useVoicePreferences } from "@/VoicePreferencesProvider";
import { useTheme } from "@/ThemeProvider";
import { useUpdateState } from "@/update-state";
import { PushToggle } from "./PushToggle";
import { RepoSettings } from "./RepoSettings";
import { SecuritySettings } from "./SecuritySettings";
import { SettingsIndex } from "@/design-system/product/SettingsIndex";
import { SettingsAction, SettingsPageHeader, SettingsSelectRow, SettingsSwitchRow } from "@/components/SettingsLayout";
import { SpaceSettings } from "./SpaceSettings";
import { TelemetrySettings } from "./TelemetrySettings";
import { UpdateSettings } from "./UpdateSettings";

const titles = {
  general: "Settings", accounts: "Coding accounts", security: "Security", spaces: "Repository search paths",
  "base-branches": "Space settings", updates: "Updates", metrics: "Performance metrics",
} as const;
type Section = keyof typeof titles;

export function SettingsPage({ open, onOpenChange, onCloseAutoFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [section, setSection] = useUpdateState<Section>("settings:section", "general");
  const home = section === "general";
  const { entryRef, detailRef, overviewRef: title } = useListDetailNavigation(home ? undefined : section, { enabled: open });
  useBackLayer(open && !home, () => setSection("general"), 150);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent layout="page" showClose={false} aria-describedby={undefined} onCloseAutoFocus={onCloseAutoFocus}
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}
      onEscapeKeyDown={event => { if (!home) { event.preventDefault(); setSection("general"); } }}>
      <SettingsPageHeader title={titles[section]} titleRef={node => { title.current = node; detailRef(node); }} backLabel={home ? "Close settings" : "Back to settings"}
        onBack={() => home ? onOpenChange(false) : setSection("general")} />
      <SettingsPanels section={section} link={(key, Icon, value) =>
        <SettingsAction ref={entryRef(key)} icon={Icon} detail={value} aria-label={titles[key]}
          onClick={() => setSection(key)}>{titles[key]}</SettingsAction>} />
    </DialogContent>
  </Dialog>;
}

// Retain each scroll viewport in checkpoint order and keep editable panels mounted between visits.
function Pane({ active, children }: { active: boolean; children: ReactNode }) {
  return <PageBody data-slot="settings-scroll" hidden={!active}>{children}</PageBody>;
}

function SettingsPanels({ section, link }: {
  section: Section; link: (section: Section, icon: LucideIcon, value?: string) => ReactNode;
}) {
  const { theme, setTheme } = useTheme();
  const { shortcut, setShortcut } = useSendShortcut();
  const { enabled, setEnabled } = useArcadeMode();
  const { account, setAccount, shake } = useVoicePreferences();
  const accounts = useTaskAccounts();
  const { signingOut, signOut } = useSignOut();
  const metrics = useTelemetrySettings();
  const [pinky, setPinky, pinkyPending, pinkyError] = usePinkyPreference();
  const pinkyId = useId();
  const arcadeId = useId();
  const shakeId = useId();
  const sharing = metrics.status;
  return <>
    <PageBody data-slot="settings-scroll" hidden={section !== "general"} width="room">
      <SettingsIndex groups={[
        { label: "Account", rows: {
          [titles.security]: link("security", ShieldCheck),
          [titles.accounts]: link("accounts", UsersRound),
        } },
        { label: "On this device", rows: {
          "Appearance theme light dark system": <PreferenceSelect label="Appearance" icon={SunMoon} value={theme} options={{ system: "System", light: "Light", dark: "Dark" }} onChange={setTheme} />,
          "Send message with keyboard shortcut enter": <PreferenceSelect label="Send message with" icon={CornerDownLeft} value={shortcut} options={{ "modifier-enter": "Cmd/Ctrl + Enter", enter: "Enter" }} onChange={setShortcut}>
            Send <span className="sr-only">message </span>with
          </PreferenceSelect>,
          "Voice input account": <VoiceAccountSetting account={account} setAccount={setAccount}
            accounts={accounts.data?.accounts} isPending={accounts.isPending} />,
          "Push notifications": <PushToggle />,
        } },
        { label: "Installation", rows: {
          [titles["base-branches"]]: link("base-branches", GitBranch),
          [titles.spaces]: link("spaces", FolderSearch),
          [titles.updates]: link("updates", ArrowUpCircle),
          [titles.metrics]: link("metrics", Activity, sharing?.available ? (sharing.pendingDisclosure ? "Review" : sharing.enabled ? "On" : "Off") : undefined),
        } },
        { label: "Experimental", rows: {
          "Pinky reminders threads": <SettingsSwitchRow icon={Sparkles} label="Pinky" id={pinkyId}
            checked={pinky} disabled={pinkyPending} onCheckedChange={setPinky}
            error={pinkyError ? "Couldn’t load Pinky settings. Try again." : undefined}
            description="Pinky remembers useful details across devices and uses your account quota to check for updates in the background." />,
          "Arcade mode games": <SettingsSwitchRow icon={Gamepad2} label="Arcade mode" id={arcadeId}
            checked={enabled} onCheckedChange={setEnabled}
            description="Auto-open games" />,
          "Shake to dictate microphone": <SettingsSwitchRow icon={AudioLines} label="Shake to dictate" id={shakeId}
            checked={shake.enabled} disabled={shake.status === "requesting"}
            onCheckedChange={value => void shake.setEnabled(value)}
            description={shake.enabled ? "Shake again to stop dictation." : "Requires motion and microphone access."}
            error={shake.error} aria-busy={shake.status === "requesting"} />,
        } },
        { rows: {
          "Sign out": <ConfirmDialog
            trigger={<SettingsAction icon={LogOut} disabled={signingOut} showChevron={false} className="text-destructive">{signingOut ? <Pending>Signing out…</Pending> : "Sign out"}</SettingsAction>}
            title="Sign out?"
            description="You'll need your passkey to sign back in on this device."
            cancel="Stay" confirm="Sign out"
            destructive disabled={signingOut} onConfirm={signOut} />,
        } },
      ]} />
    </PageBody>
    <Pane active={section === "spaces"}><RepoSettings /></Pane>
    <Pane active={section === "base-branches"}><SpaceSettings /></Pane>
    <Pane active={section === "updates"}><UpdateSettings active={section === "updates"} /></Pane>
    <Pane active={section === "accounts"}>{section === "accounts" && <CodingAccounts />}</Pane>
    <Pane active={section === "security"}>{section === "security" && <SecuritySettings />}</Pane>
    <Pane active={section === "metrics"}><TelemetrySettings {...metrics} /></Pane>
  </>;
}

function PreferenceSelect<T extends string>({ label, icon: Icon, value, options, onChange, children }: {
  label: string; icon: LucideIcon; value: T; options: Record<T, string>; onChange: (value: T) => void; children?: ReactNode;
}) {
  return <SettingsSelectRow label={label} icon={Icon} labelContent={children} value={value}
    onValueChange={key => { if (Object.hasOwn(options, key)) onChange(key as T); }}>
    {Object.keys(options).map(key => <SelectItem key={key} value={key}>{options[key as T]}</SelectItem>)}
  </SettingsSelectRow>;
}
