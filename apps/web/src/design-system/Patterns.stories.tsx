import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { Bell, CircleAlert, CornerDownLeft, Gamepad2, MessageSquare, Moon, Pin, ShieldCheck, Sparkles } from "lucide-react";
import { SettingsAction, SettingsCard, SettingsGroup, SettingsSelectRow, SettingsSwitchRow } from "../components/SettingsLayout";
import { FieldDescription } from "../components/ui/field";
import { SelectItem } from "../components/ui/select";
import { NavigationEntry, NavigationList, NavigationSection } from "../components/NavigationSection";
import { SearchField } from "../components/SearchField";
import { Icon, Inline, Surface, Text } from "./primitives/layout";
import { EmptyState as Empty } from "../components/EmptyState";
import { Alert } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Choice, Example, Flag, Reference } from "./Example";
import { Preview } from "./Preview";
import { DensityPicker } from "./DensityPicker";
import type { Density } from "./tokens/foundations";

const meta = { title: "PDS/Patterns", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const sessions = [
  { id: 1, title: "Review permissions", group: "Needs you" },
  { id: 2, title: "Plan the next release", group: "Pinned" },
  { id: 3, title: "Improve search", group: "Recent tasks", detail: "Web app" },
  { id: 4, title: "Improve search", group: "Recent tasks", detail: "Documentation" },
  { id: 5, title: "Keep keyboard focus after closing the account menu", group: "Recent tasks" },
];

function SidebarExample() {
  const [density, setDensity] = useState<Density>("compact");
  const [active, setActive] = useState(sessions[2]);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const matches = sessions.filter(row => [row.title, row.detail].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <Preview title="Session sidebar">
    <DensityPicker value={density} onChange={setDensity} />
    <Surface className="mx-auto w-full max-w-80 py-3">
      <NavigationList density={density} onCancel={() => { setQuery(""); input.current?.focus(); }}>
        <SearchField inputRef={input} label="Search sessions" placeholder="Search sessions"
          clearLabel="Clear search" compact className="mx-3" value={query} onChange={setQuery} />
        {Array.from(new Set(matches.map(row => row.group)), group =>
          <NavigationSection key={group} title={group}>
            {matches.filter(row => row.group === group).map(row =>
              <NavigationEntry key={row.id} current={row === active} description={row.detail}
                title={row.title} onClick={() => setActive(row)}
                start={group === "Needs you" ? <CircleAlert className="text-warning" /> : <MessageSquare />}
                end={group === "Pinned" && <Icon icon={Pin} size="inline" />}>
                {row.title}
              </NavigationEntry>)}
          </NavigationSection>)}
        {!matches.length && <p role="status" className="px-4 py-3">No matching sessions</p>}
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
  const [appearance, setAppearance] = useState("light");
  const [shortcut, setShortcut] = useState("modified");
  const [expanded, setExpanded] = useState(false);
  return <Preview title="Settings" dark={appearance === "dark"}>
    <SettingsGroup label="Account">
      <SettingsCard divided>
        <SettingsAction icon={ShieldCheck} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Security</SettingsAction>
        {expanded && <SettingsSwitchRow id="alerts" label="Sign-in alerts" defaultChecked />}
      </SettingsCard>
    </SettingsGroup>
    <SettingsGroup label="On this device">
      <SettingsCard divided>
        <SettingsSelectRow label="Appearance" icon={Moon} value={appearance} onValueChange={setAppearance}>
          <SelectItem value="light">Light</SelectItem>
          <SelectItem value="dark">Dark</SelectItem>
        </SettingsSelectRow>
        <SettingsSelectRow label="Send with" icon={CornerDownLeft} value={shortcut} onValueChange={setShortcut}>
          <SelectItem value="enter">Enter</SelectItem>
          <SelectItem value="modified">Cmd/Ctrl + Enter</SelectItem>
        </SettingsSelectRow>
        <SettingsSwitchRow id="push" label="Push notifications" icon={Bell} defaultChecked />
      </SettingsCard>
    </SettingsGroup>
    <SettingsGroup label="Experimental">
      <SettingsCard divided>
        <SettingsSwitchRow id="pinky" label="Pinky" icon={Sparkles} defaultChecked>
          <FieldDescription>A room for project reminders and agent threads.</FieldDescription>
        </SettingsSwitchRow>
        <SettingsSwitchRow id="arcade" label="Arcade mode" icon={Gamepad2}>
          <FieldDescription>Auto-open games</FieldDescription>
        </SettingsSwitchRow>
      </SettingsCard>
    </SettingsGroup>
    <Reference code={'<SettingsCard divided>\n  <SettingsSwitchRow id="push" label="Push notifications" />\n</SettingsCard>'}
      properties={{ divided: "Separate neighboring settings.", label: "Visible setting name.", id: "Links a switch to its label.", icon: "Optional leading Lucide icon.", children: "Add a short explanation when the effect is unclear." }} />
  </Preview>;
}

// Keep the original public links when moving Settings and renaming the sidebar.
export const Settings: Story = { render: () => <SettingsRows /> };
export const Sidebar: Story = { name: "Navigation", render: () => <SidebarExample /> };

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
  const invalid = sent && !name.trim();
  return <Example title="Form" usage="Keep the draft when validation fails. Describe the correction beside the field."
    code={'<form onSubmit={save}>\n  <label htmlFor="name">Name</label>\n  <Input id="name" aria-invalid={invalid} />\n  <Button type="submit">Save</Button>\n</form>'}
    properties={{ onSubmit: "Handle the keyboard and submit button together.", "aria-describedby": "Reference nearby help or error text.", "aria-invalid": "Expose an invalid entry after submission." }}>
    <form className="grid gap-3" onSubmit={event => { event.preventDefault(); setSent(true); }}>
      <label htmlFor="name">Workspace name</label>
      <Input id="name" value={name} aria-invalid={invalid} aria-describedby="result"
        onChange={e => { setName(e.target.value); setSent(false); }} />
      <output id="result" className={invalid ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
        {invalid ? "Enter a workspace name." : sent ? "Saved in this preview" : "Use a short, recognizable name."}
      </output>
      <Button type="submit">Save</Button>
    </form>
  </Example>;
}

function FeedbackExample() {
  const [variant, setVariant] = useState<"info" | "warning" | "destructive">("warning");
  const messages = { info: "Changes saved.", warning: "Connection interrupted. Your draft is saved locally.", destructive: "Sync failed. Try again." };
  return <Example title="Feedback" usage="Describe the outcome and make the next action clear. Reserve urgent announcements for errors."
    controls={<Choice label="Variant" options={["info", "warning", "destructive"]} value={variant} change={setVariant} />}
    code={`<Alert variant="${variant}">${messages[variant]}</Alert>`}
    properties={{ variant: "Info, warning or destructive.", role: "Use status for routine updates and alert for urgent errors." }}>
    <Alert variant={variant} role={variant === "destructive" ? "alert" : "status"}>{messages[variant]}</Alert>
    {variant !== "info" && <Button variant="outline" onClick={() => setVariant("info")}>Retry</Button>}
  </Example>;
}
export const EmptyState: Story = { name: "EmptyState", render: () => <EmptyExample /> };
export const Form: Story = { render: () => <FormExample /> };
export const Feedback: Story = { render: () => <FeedbackExample /> };
