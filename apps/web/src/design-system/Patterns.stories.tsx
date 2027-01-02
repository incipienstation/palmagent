import { ViewerExample, ControlsExample, MenuExample, CopyExample, DownloadExample, MetadataExample, DisclosureExample } from "./ViewerExamples";
import { EditExample, ActionsExample, DiscardExample } from "./EditingExamples";
import { OptionItemExample, OptionListExample, PickerExample, SearchPickerExample, FilterPanelExample, SearchResultsExample } from "./SelectionExamples";
import { ConfirmExample, FocusExample, FormOverlayExample, OverlayExample } from "./OverlayExamples";
import { EntryExample, PanelExample, ActionFeedbackExample, BackExample, FloatingExample, ListDetailExample, PageExample, ViewStateExample } from "./PatternExamples";
import { HeaderExample, MotionExample } from "./OverlayInteractionExamples";
import { searchCollection, SearchResults as Results } from "@/shared/ui/patterns/SearchResults";
import { Feedback as FeedbackMessage } from "@/shared/ui/patterns/Feedback";
import { toast, ToastRegion } from "@/shared/ui/toaster";
import { Progress } from "@/shared/ui/progress";
import { EditForm as Editor, EditField, FormActions as Actions } from "@/shared/ui/patterns/EditForm";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConnectionFeedback as Connection, UpdateStatus } from "./product/ConnectionFeedback";
import { HeaderTitle } from "@/shared/ui/navigation-header";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Activity, Bell, CircleAlert, CornerDownLeft, Gamepad2, MessageSquare, Moon, Pin, ShieldCheck, Sparkles } from "lucide-react";
import { SettingsIndex } from "./product/SettingsIndex";
import { VoiceAccountSetting } from "@/design-system/product/VoiceAccountSetting";
import { SettingsAction, SettingsSelectRow, SettingsSwitchRow } from "../components/SettingsLayout";
import { SelectItem } from "@/shared/ui/select";
import { NavigationEntry as Entry, NavigationList, NavigationSection } from "@/shared/ui/patterns/Navigation";
import { SearchField } from "@/shared/ui/search-field";
import { Icon, Inline, Surface, Text } from "@/shared/ui/primitives/layout";
import { EmptyState as Empty } from "../components/EmptyState";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Choice, Example, Flag, Reference } from "./Example";
import { Preview, useChoice, usePreview } from "./Preview";
import { DensityPicker } from "./DensityPicker";
import type { Density } from "@/shared/ui/tokens/foundations";

const meta = { title: "PDS/Patterns", id: "pds-patterns", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj;

export const ContentViewer: Story = { args: { layout: "media", longTitle: false }, render: () => <ViewerExample /> };
export const ViewerHeader: Story = { args: { layout: "media", longTitle: true }, render: () => <ViewerExample header /> };
export const ViewerControls: Story = { render: () => <ControlsExample /> };
export const ActionMenu: Story = { render: () => <MenuExample /> };
export const CopyButton: Story = { render: () => <CopyExample /> };
export const DownloadButton: Story = { render: () => <DownloadExample /> };
export const DescriptionList: Story = { render: () => <MetadataExample /> };
export const Disclosure: Story = { render: () => <DisclosureExample /> };
export const BackButton: Story = { render: () => <BackExample /> };
export const PageLayout: Story = { render: () => <PageExample /> };
export const NavigationPanel: Story = { render: () => <PanelExample /> };
export const NavigationEntry: Story = { render: () => <EntryExample /> };
export const EditForm: Story = { render: () => <EditExample /> };
export const FormActions: Story = { render: () => <ActionsExample /> };
export const DiscardChanges: Story = { render: () => <DiscardExample /> };
export const ListDetail: Story = { render: () => <ListDetailExample /> };
export const ActionFeedback: Story = { render: () => <ActionFeedbackExample /> };
export const ViewState: Story = { args: { state: "Refresh failed", compact: false }, render: () => <ViewStateExample /> };
export const FloatingControls: Story = { render: () => <FloatingExample /> };
export const OptionItem: Story = { render: () => <OptionItemExample /> };
export const OptionList: Story = { render: () => <OptionListExample /> };
export const Picker: Story = { render: () => <PickerExample /> };
export const SearchPicker: Story = { render: () => <SearchPickerExample /> };
export const SearchResults: Story = { render: () => <SearchResultsExample /> };
export const FilterPanel: Story = { render: () => <FilterPanelExample /> };
export const Overlay: Story = { render: () => <OverlayExample /> };
export const OverlayHeader: Story = { render: () => <HeaderExample /> };
export const OverlayMotion: Story = { render: () => <MotionExample /> };
export const ConfirmDialog: Story = { render: () => <ConfirmExample /> };
export const FormOverlay: Story = { render: () => <FormOverlayExample /> };
export const FocusReturn: Story = { render: () => <FocusExample /> };

const sessions = [
  { id: 1, title: "Review permissions", group: "Needs you" },
  { id: 2, title: "Plan the next release", group: "Pinned" },
  { id: 3, title: "Improve search", group: "Recent tasks", detail: "Web app" },
  { id: 4, title: "Improve search", group: "Recent tasks", detail: "Documentation" },
  { id: 5, title: "Keep keyboard focus after closing the account menu", group: "Recent tasks" },
  { id: 6, title: "Archived report", group: "Archived" },
];

function SidebarExample() {
  const [density, setDensity] = useState<Density>("compact");
  const [active, setActive] = useState(sessions[2]);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [all, setAll] = useState(false);
  const result = searchCollection(all ? sessions : sessions.filter(row => row.group !== "Archived"), query,
    (row, needle) => [row.title, row.detail].join(" ").toLocaleLowerCase().includes(needle));
  const { rows: matches } = result;
  return <Preview title="Session sidebar">
    <DensityPicker value={density} onChange={setDensity} />
    <Surface className="mx-auto w-full max-w-80 py-3">
      <NavigationList density={density} onCancel={() => { setQuery(""); setAll(false); input.current?.focus(); }}>
        <SearchField inputRef={input} label="Search sessions" placeholder={all ? "Search all tasks" : "Search active tasks"}
          clearLabel="Clear search" compact className="mx-3" value={query} onChange={setQuery} />
        {all && <Button variant="ghost" size="sm" className="mx-2" onClick={() => setAll(false)}>Active sessions</Button>}
        <Results compact loaded pending={false} result={result} label="Loading sessions" noMatches="No matching sessions"
          expand={all ? undefined : { label: "Search all tasks", onSelect: () => setAll(true) }} />
        {Array.from(new Set(matches.map(row => row.group)), group =>
          <NavigationSection key={group} title={group}>
            {matches.filter(row => row.group === group).map(row =>
              <Entry key={row.id} current={row === active} labelLines={query.trim() ? 2 : undefined} description={row.detail}
                title={row.title} onClick={() => setActive(row)}
                start={group === "Needs you" ? <CircleAlert className="text-warning" /> : <MessageSquare />}
                end={group === "Pinned" && <Icon icon={Pin} size="inline" />}>
                {row.title}
              </Entry>)}
          </NavigationSection>)}
      </NavigationList>
    </Surface>
    <Inline wrap asChild>
      <section aria-label="Current session">
        <Text variant="control" tone="muted">Current session</Text>
        <output><Text variant="detail">{[active.title, active.detail].filter(Boolean).join(" · ")}</Text></output>
      </section>
    </Inline>
    <Reference code={'<NavigationList density="compact">\n  <NavigationEntry current={active} description={space}>{title}</NavigationEntry>\n</NavigationList>'}
      properties={{ density: "Set once for a list.", current: "Marks the active destination.", description: "Distinguish identical titles using the shortest helpful detail.", onCancel: "Escape clears the search and returns focus." }} />
  </Preview>;
}

function SettingsRows() {
  const { dark, setDark } = usePreview();
  const [shortcut, setShortcut] = useState("modified");
  const [voice, setVoice] = useState("local");
  const [expanded, setExpanded] = useState(false);
  return <Preview title="Settings" wide settings>
    <SettingsIndex groups={[
      { label: "Account", rows: {
        "Security alerts": <><SettingsAction icon={ShieldCheck} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Security</SettingsAction>
        {expanded && <SettingsSwitchRow id="alerts" label="Sign-in alerts" defaultChecked />}</>,
      } },
      { label: "On this device", rows: {
        "Appearance theme": <SettingsSelectRow label="Appearance" icon={Moon} value={dark ? "dark" : "light"} onValueChange={value => setDark(value === "dark")}>
          <SelectItem value="light">Light</SelectItem>
          <SelectItem value="dark">Dark</SelectItem>
        </SettingsSelectRow>,
        "Send with enter": <SettingsSelectRow label="Send with" icon={CornerDownLeft} value={shortcut} onValueChange={setShortcut}>
          <SelectItem value="enter">Enter</SelectItem>
          <SelectItem value="modified">Cmd/Ctrl + Enter</SelectItem>
        </SettingsSelectRow>,
        "Voice input account": <VoiceAccountSetting account={voice} setAccount={setVoice} accounts={[
          { id: "local", name: "Local", agent: "codex", enabled: true, available: true },
          { id: "work", name: "Mobile development team", agent: "codex", enabled: true, available: true },
        ]} />,
        "Push notifications": <SettingsSwitchRow id="push" label="Push notifications" icon={Bell} defaultChecked />,
      } },
      { label: "Installation", rows: {
        "Share performance metrics": <SettingsSwitchRow id="metrics" label="Share performance metrics" icon={Activity} />,
      } },
      { label: "Experimental", rows: {
        "Pinky reminders": <SettingsSwitchRow id="pinky" label="Pinky" icon={Sparkles} defaultChecked
          description="A room for project reminders and agent threads." />,
        "Arcade mode games": <SettingsSwitchRow id="arcade" label="Arcade mode" icon={Gamepad2}
          description="Auto-open games" />,
      } },
    ]} />
    <Reference code={'<SettingsIndex groups={[{ label: "On this device",\n  rows: { "Push notifications": <SettingsSwitchRow id="push" label="Push notifications" /> }\n}]} />'}
      properties={{ groups: "Group related controls. Each row key supplies search terms.", label: "Visible setting name.", id: "Links a switch to its label.", icon: "Optional leading Lucide icon.", description: "Explain the effect of a preference.", error: "Announce a failed change." }} />
  </Preview>;
}

export const Settings: Story = { render: () => <SettingsRows /> };
export const Sidebar: Story = { render: () => <SidebarExample /> };

function EmptyExample() {
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState(false);
  return <Example title="EmptyState" usage="Explain the empty list and offer one useful next action. Hide the action while loading."
    controls={<Flag label="Loading" value={pending} change={next => { setPending(next); setCreated(false); }} />}
    code={'<EmptyState icon={MessageSquare} title="No tasks yet" action={{ label: "New task", onClick: create }} />'}
    properties={{ title: "Describe the current state.", subtitle: "Explain what will appear here.", action: "Optional label and callback.", pending: "Show a spinner and announce loading." }}>
    {created ? <><output>Draft created</output><Button variant="outline" onClick={() => setCreated(false)}>Reset</Button></> :
      <Empty icon={MessageSquare} pending={pending} title={pending ? "Loading tasks…" : "No tasks yet"}
        subtitle={pending ? undefined : "Your conversations will appear here."}
        action={pending ? undefined : { label: "New task", onClick: () => setCreated(true) }} />}
  </Example>;
}

function FormExample() {
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);
  return <Example title="Form" usage="Keep the draft when validation fails. Describe the correction beside the field."
    code={'<EditForm errors={{ workspace: error }} onSubmit={save}>\n  <EditField id="workspace" label="Workspace name"><Input /></EditField>\n  <FormActions action="Save" />\n</EditForm>'}
    properties={{ onSubmit: "Handle the keyboard and submit button together.", errors: "Link the error to the control and mark it invalid.", description: "Show help or a confirmation when there is no error." }}>
    <Editor className="grid gap-3" onSubmit={() => setSent(true)} errors={{ workspace: name.trim() ? undefined : "Enter a workspace name." }}>
      <EditField id="workspace" label="Workspace name" description={sent ? <output>Saved in this preview</output> : "Use a short, recognizable name."}>
        <Input value={name} onChange={e => { setName(e.target.value); setSent(false); }} />
      </EditField>
      <Actions action="Save" />
    </Editor>
  </Example>;
}

const feedbackOptions = ["Notice", "Pending", "Success", "Error", "Progress", "Toast"] as const;
function FeedbackExample() {
  const [variant, setVariant] = useChoice("variant", feedbackOptions);
  const [value, setValue] = useState(40);
  const [retrying, setRetrying] = useState(false);
  const finishRetry = useEffectEvent(() => {
    setRetrying(false);
    setVariant("Success");
  });
  useEffect(() => {
    if (!retrying) return;
    const timer = window.setTimeout(finishRetry, 900);
    return () => window.clearTimeout(timer);
  }, [retrying]);
  const reference: Record<typeof variant, { code: string; properties: Record<string, string> }> = {
    Notice: { code: '<Alert variant="warning" role="status">Draft saved locally.</Alert>',
      properties: { role: "Use status for routine updates and alert for urgent errors.", variant: "Choose the tone of the alert." } },
    Pending: { code: '<Feedback state="pending">Syncing draft…</Feedback>',
      properties: { state: "Show progress while waiting." } },
    Success: { code: '<Feedback state="success">Draft synced.</Feedback>',
      properties: { state: "Confirm a completed action." } },
    Error: { code: '<Feedback state="error" retry={{ busy, onRetry }}>Sync failed.</Feedback>',
      properties: { state: "Explain the failure.", retry: "Pass busy and onRetry to keep the action beside its explanation." } },
    Progress: { code: `<Progress value={${value}} aria-label="Upload" />`,
      properties: { value: "Report measured progress.", max: "Defaults to 100." } },
    Toast: { code: '<>\n  <ToastRegion theme="system" />\n  <Button onClick={() => toast({ title: "Changes saved" })}>Save</Button>\n</>',
      properties: { theme: "Mount one ToastRegion for the app.", onClick: "Show a brief confirmation after the action succeeds." } },
  };
  return <Example title="Feedback" usage="Keep actionable errors visible. Use a toast for a short confirmation and show progress when the amount of work is known."
    controls={<Choice label="Variant" options={feedbackOptions} value={variant} change={next => { setRetrying(false); setVariant(next); }} />}
    {...reference[variant]}>
    {variant === "Notice" && <Alert variant="warning" role="status">Draft saved locally.</Alert>}
    {variant === "Pending" && <FeedbackMessage state="pending">Syncing draft…</FeedbackMessage>}
    {variant === "Success" && <FeedbackMessage state="success">Draft synced.</FeedbackMessage>}
    {variant === "Error" && <FeedbackMessage state="error" retry={{ busy: retrying, onRetry: () => setRetrying(true) }}>Sync failed.</FeedbackMessage>}
    {variant === "Progress" && <>
      <Progress value={value} aria-label="Upload" />
      <Button variant="outline" onClick={() => setValue(value === 100 ? 0 : value + 20)}>{value === 100 ? "Reset" : "Advance"}</Button>
    </>}
    {variant === "Toast" && <><ToastRegion theme="system" /><Button onClick={() => toast({ title: "Changes saved" })}>Save</Button></>}
  </Example>;
}
export const EmptyState: Story = { render: () => <EmptyExample /> };
export const Form: Story = { render: () => <FormExample /> };
export const Feedback: Story = { args: { variant: "Notice" }, render: () => <FeedbackExample /> };

const connections = ["Offline", "Reconnecting", "Updating", "Paused", "Connected"] as const;
function ConnectionExample() {
  const [state, change] = useChoice("state", connections);
  const connection = {
    code: `<ConnectionFeedback offline={${state === "Offline"}} />`,
    properties: { offline: "Show a static label while offline and progress while reconnecting." },
  };
  const reference = {
    Offline: connection,
    Reconnecting: connection,
    Updating: { code: '<UpdateStatus label="Updating Palmagent…" />', properties: { label: "Explain the update state." } },
    Paused: { code: '<UpdateStatus label="Update paused" retry={resume} />',
      properties: { label: "Explain the update state.", retry: "Offer a retry when paused." } },
    Connected: { code: '<HeaderTitle>Review layout</HeaderTitle>', properties: { children: "Use the regular header when connected." } },
  };
  return <Example title="Connection feedback" usage="Show connectivity in the header. A server restart or app update takes over until it finishes."
    controls={<Choice label="Connection" options={connections} value={state} change={change} />}
    {...reference[state]}>
    <div className="@container/appbar">
      <HeaderTitle>
        <span className="text-sm font-semibold text-strong">Review layout</span>
        {state === "Offline" || state === "Reconnecting" ? <Connection offline={state === "Offline"} />
          : <span className="text-xs text-muted-foreground">Sample app · Codex</span>}
      </HeaderTitle>
    </div>
    {state === "Updating" && <UpdateStatus label="Updating Palmagent…" />}
    {state === "Paused" && <UpdateStatus label="Update paused" retry={() => change("Updating")} />}
  </Example>;
}
export const ConnectionFeedback: Story = { args: { state: "Offline" }, render: () => <ConnectionExample /> };
