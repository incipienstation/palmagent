import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { CalendarDays, Clock, Folder, Repeat } from "lucide-react";
import type { Repo, RoutinePreset, TaskStatus } from "@palmagent/shared";
import { AgentTag, RepoChip, StatusBadge } from "../components/chips";
import { PinkyMessage } from "../components/PinkyMessage";
import { PinkyChatActions } from "../components/PinkyChatActions";
import { Bubble, BubbleContent } from "../components/ui/bubble";
import { ComposerAction, ComposerInput, ComposerSurface } from "../components/ComposerPrimitives";
import { InputGroupAddon } from "../components/ui/input-group";
import { SendShortcutProvider } from "../SendShortcutProvider";
import { SettingsCard, SettingsSelectRow, SettingsSwitchRow } from "../components/SettingsLayout";
import { SpaceRow } from "../components/SpaceRow";
import { spaceQualifier } from "../space-context";
import { SpaceSelectOptions } from "../components/SpaceSelectOptions";
import { SelectItem } from "../components/ui/select";
import { Inline, Text } from "./primitives/layout";
import { Choice, Example, Flag } from "./Example";

const meta = { title: "PDS/Product", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const spaces = new Map<string, Repo>(["design", "research"].map(id => [id, {
  id, name: "Workspace", path: `/projects/${id}/workspace`, vcs: "git", defaultBaseRef: "main", createdAt: 0,
}]));

function TaskExample() {
  const [status, setStatus] = useState<TaskStatus>("running");
  const [isolated, setIsolated] = useState(true);
  return <Example title="Task" usage="Show the project above the title. Pair a colored status indicator with its text label."
    controls={<><Choice label="Status" options={["queued", "running", "awaiting_input", "awaiting_approval", "idle", "failed", "cancelled"]} value={status} change={setStatus} />
      <Flag label="Isolated workspace" value={isolated} change={setIsolated} /></>}
    code={'<RepoChip repo={repo} isolated={isolated} />\n<StatusBadge status={task.status} />'}
    properties={{ repo: "The task’s project.", isolated: "Show the worktree indicator.", status: "Use the task state to resolve both the label and tone." }}>
    <RepoChip repo={spaces.get("design")} isolated={isolated} />
    <Text variant="title">Review the search experience</Text>
    <Inline wrap className="justify-between"><StatusBadge status={status} /><AgentTag agent="codex" /></Inline>
  </Example>;
}

function SpaceExample() {
  const [value, setValue] = useState("design");
  const [base, setBase] = useState(false);
  const [latest] = useState(() => Date.now() - 3 * 60_000);
  return <Example title="Space" usage="Include enough path context to distinguish two workspaces with the same name."
    controls={<Flag label="Show base branch" value={base} change={setBase} />}
    code={'<SpaceRow repo={repo} qualifier={spaceQualifier(repo, repos)} activity={activity} onSelect={select} />\n<SpaceSelectOptions repos={repos} showBaseRef={showBaseRef} />'}
    properties={{ repo: "The Space shown in the row.", qualifier: "The shortest unique path suffix.", activity: "Recent work and requests for attention.",
      onSelect: "Open the Space. This example updates the picker.", repos: "All spaces used to resolve duplicate names.", options: "Optional subset of choices.", showBaseRef: "Show the default starting point." }}>
    <ul data-pds-density="comfortable" className="divide-y" aria-label="Spaces list">
      {Array.from(spaces.values(), repo => <li key={repo.id}>
        <SpaceRow repo={repo} current={value === repo.id} qualifier={spaceQualifier(repo, spaces)}
          onSelect={() => setValue(repo.id)} activity={repo.id === "design" ? { latest, attention: 1, running: 1, queued: 0 } : undefined} />
      </li>)}
    </ul>
    <SettingsCard><SettingsSelectRow label="Space" icon={Folder} value={value} onValueChange={setValue}>
      <SpaceSelectOptions repos={spaces} showBaseRef={base} />
    </SettingsSelectRow></SettingsCard>
    <output className="text-sm text-muted-foreground wrap-anywhere">{spaces.get(value)?.path}</output>
  </Example>;
}

function PinkyExample() {
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  return <Example title="Pinky" usage="Preview a short exchange. Messages stay in this example and are cleared when you leave the page."
    code={'<PinkyMessage self>\n  <Bubble align="end"><BubbleContent>{text}</BubbleContent></Bubble>\n</PinkyMessage>'}
    properties={{ self: "Align the author’s own reply to the end.", children: "Message content inside the conversation.", target: "An optional reply target for persisted messages." }}>
    <PinkyChatActions.Provider value={{}}>
      <PinkyMessage>What should we review today?</PinkyMessage>
      {["The new sidebar", ...messages].map((text, index) => <PinkyMessage key={index} self>
        <Bubble align="end"><BubbleContent>{text}</BubbleContent></Bubble>
      </PinkyMessage>)}
    </PinkyChatActions.Provider>
    <form onSubmit={event => {
      event.preventDefault();
      if (draft.trim()) { setMessages([...messages, draft.trim()]); setDraft(""); }
    }}>
      <SendShortcutProvider>
        <ComposerSurface aria-label="Message composer" data-expanded={false} data-inline-compose>
          <ComposerInput textarea={input} aria-label="Message" placeholder="Message" expanded={false}
            submitOnEnter value={draft} onChange={event => setDraft(event.target.value)} />
          <InputGroupAddon align="inline-end" className="composer-toolbar composer-actions">
            <ComposerAction type="submit" aria-label="Send" disabled={!draft.trim()} />
          </InputGroupAddon>
        </ComposerSurface>
      </SendShortcutProvider>
    </form>
  </Example>;
}

const frequencies = { manual: "Manual", daily: "Daily", weekdays: "Weekdays" } satisfies Partial<Record<RoutinePreset, string>>;

function RoutineExample() {
  const [preset, setPreset] = useState<keyof typeof frequencies>("daily");
  const [hour, setHour] = useState("09:00");
  const [enabled, setEnabled] = useState(true);
  return <Example title="Routine" usage="Show time only for schedules that need it. This preview does not schedule a run."
    code={'<SettingsSelectRow label="Frequency" icon={Repeat} value={preset} onValueChange={setPreset}>{choices}</SettingsSelectRow>'}
    properties={{ value: "Current frequency or hour.", onValueChange: "Change the schedule draft.", checked: "Enable or pause the routine." }}>
    <SettingsCard divided>
      <SettingsSwitchRow id="enabled" icon={CalendarDays} label="Project review" checked={enabled} onCheckedChange={setEnabled} />
      <SettingsSelectRow label="Frequency" icon={Repeat} value={preset}
        onValueChange={key => { if (Object.hasOwn(frequencies, key)) setPreset(key as keyof typeof frequencies); }}>
        {Object.entries(frequencies).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
      </SettingsSelectRow>
      {preset !== "manual" && <SettingsSelectRow icon={Clock} label="Time" value={hour} onValueChange={setHour}>
        {["09:00", "12:00", "17:00"].map(time => <SelectItem key={time} value={time}>{time}</SelectItem>)}
      </SettingsSelectRow>}
    </SettingsCard>
    <output className="text-sm">{!enabled ? "Paused" : preset === "manual" ? "Manual" : `${frequencies[preset]} at ${hour}`}</output>
  </Example>;
}

export const Task: Story = { render: () => <TaskExample /> };
export const Space: Story = { render: () => <SpaceExample /> };
export const Pinky: Story = { render: () => <PinkyExample /> };
export const Routine: Story = { render: () => <RoutineExample /> };
