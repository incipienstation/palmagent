import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Bell, CornerDownLeft, Folder, Gamepad2, ListTodo, Moon, ShieldCheck, Sparkles } from "lucide-react";
import { NavigationEntry, NavigationList } from "../components/NavigationSection";
import { SettingsAction, SettingsCard, SettingsGroup, SettingsSelectRow, SettingsSwitchRow } from "../components/SettingsLayout";
import { Button } from "../components/ui/button";
import { CodeBlock, CodeBlockContent } from "../components/ui/code-block";
import { CodeBlockToolbar } from "../components/CodeBlockToolbar";
import { FieldDescription } from "../components/ui/field";
import { SelectItem } from "../components/ui/select";
import { Inline } from "./primitives/layout";
import { Input } from "../components/ui/input";
import { Pending } from "../components/ui/spinner";
import { SlidingToggleGroup, ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Preview } from "./Preview";
import { typeStyle } from "./tokens/foundations";

const meta = { title: "PDS/Components", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const source = 'const task = { title: "Review changes", status: "Running", space: "Workspace" };';

function ControlStates() {
  const [current, setCurrent] = useState("Tasks");
  const [view, setView] = useState("Open");
  const [wrap, setWrap] = useState(false);
  const [title, setTitle] = useState("Review changes");
  const [action, setAction] = useState("");
  return <Preview title="Control states">
    <SettingsGroup label="Navigation">
      <NavigationList className="grid gap-1">
        {[{ label: "Tasks", Icon: ListTodo }, { label: "Spaces", Icon: Folder }].map(({ label, Icon }) =>
          <NavigationEntry key={label} current={current === label} start={<Icon aria-hidden />} onClick={() => setCurrent(label)}>
            {label}
          </NavigationEntry>)}
      </NavigationList>
    </SettingsGroup>
    <SettingsGroup label="Selection">
      <ToggleGroup type="single" aria-label="Group by" defaultValue="status">
        <ToggleGroupItem value="status">Status</ToggleGroupItem>
        <ToggleGroupItem value="space">Space</ToggleGroupItem>
      </ToggleGroup>
      <SlidingToggleGroup aria-label="View" value={view} onValueChange={setView}
        options={["Open", "Closed"].map(label => ({ value: label, label }))} />
    </SettingsGroup>
    <SettingsGroup label="Line wrapping">
      <CodeBlock>
        <CodeBlockToolbar filename="task.js" source={source} wrap={wrap} onWrap={() => setWrap(!wrap)} />
        <CodeBlockContent wrap={wrap}>{source}</CodeBlockContent>
      </CodeBlock>
    </SettingsGroup>
    <SettingsGroup label="Validation">
      <Input value={title} onChange={event => { setTitle(event.target.value); setAction(""); }} aria-label="Task title"
        placeholder="Task title" aria-invalid={!title.trim()} aria-describedby="title-feedback" />
      <p id="title-feedback" className={typeStyle.detail}>
        {title.trim() ? "Ready to save" : "Enter a task title."}
      </p>
    </SettingsGroup>
    <SettingsGroup label="Actions">
      <Inline wrap>
        <Button disabled={!title.trim()} onClick={() => setAction("Saved")}>Save</Button>
        <Button variant="secondary" onClick={() => setAction("Cancelled")}>Cancel</Button>
        <Button variant="destructive" onClick={() => setAction("Removed")}>Remove</Button>
        <Button variant="outline" disabled aria-busy><Pending>Saving</Pending></Button>
      </Inline>
      <output className={typeStyle.detail}>{action}</output>
    </SettingsGroup>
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
  </Preview>;
}

export const States: Story = { render: () => <ControlStates /> };
export const Settings: Story = { render: () => <SettingsRows /> };
