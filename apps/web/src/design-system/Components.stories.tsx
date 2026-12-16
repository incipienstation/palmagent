import { ActionExample, BadgeExample, FieldExample, ListExample, OptionsExample, OverlayExample, SelectExample, SwitchExample } from "./ControlExamples";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Folder, ListTodo } from "lucide-react";
import { NavigationEntry, NavigationList } from "../components/NavigationSection";
import { SettingsGroup } from "../components/SettingsLayout";
import { Button as Action } from "../components/ui/button";
import { CodeBlock, CodeBlockContent } from "../components/ui/code-block";
import { CodeBlockToolbar } from "../components/CodeBlockToolbar";
import { Inline } from "./primitives/layout";
import { Input as TextInput } from "../components/ui/input";
import { Pending } from "../components/ui/spinner";
import { SlidingToggleGroup, ToggleGroup as Group, ToggleGroupItem } from "../components/ui/toggle-group";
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
      <Group type="single" aria-label="Group by" defaultValue="status">
        <ToggleGroupItem value="status">Status</ToggleGroupItem>
        <ToggleGroupItem value="space">Space</ToggleGroupItem>
      </Group>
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
      <TextInput value={title} onChange={event => { setTitle(event.target.value); setAction(""); }} aria-label="Task title"
        placeholder="Task title" aria-invalid={!title.trim()} aria-describedby="title-feedback" />
      <p id="title-feedback" className={typeStyle.detail}>
        {title.trim() ? "Ready to save" : "Enter a task title."}
      </p>
    </SettingsGroup>
    <SettingsGroup label="Actions">
      <Inline wrap>
        <Action disabled={!title.trim()} onClick={() => setAction("Saved")}>Save</Action>
        <Action variant="secondary" onClick={() => setAction("Cancelled")}>Cancel</Action>
        <Action variant="destructive" onClick={() => setAction("Removed")}>Remove</Action>
        <Action variant="outline" disabled aria-busy><Pending>Saving</Pending></Action>
      </Inline>
      <output className={typeStyle.detail}>{action}</output>
    </SettingsGroup>
  </Preview>;
}

export const States: Story = { render: () => <ControlStates /> };

export const Button: Story = { name: "Button", render: () => <ActionExample /> };
export const IconButton: Story = { name: "IconButton", render: () => <ActionExample icon /> };
export const Input: Story = { name: "Input", render: () => <FieldExample /> };
export const Textarea: Story = { render: () => <FieldExample multiline /> };
export const Select: Story = { render: () => <SelectExample /> };
export const Switch: Story = { render: () => <SwitchExample /> };
export const Badge: Story = { render: () => <BadgeExample /> };
export const List: Story = { render: () => <ListExample /> };
export const ListItem: Story = { name: "ListItem", render: () => <ListExample single /> };
export const Tabs: Story = { render: () => <OptionsExample tabs /> };
export const ToggleGroup: Story = { name: "ToggleGroup", render: () => <OptionsExample /> };
export const Dialog: Story = { render: () => <OverlayExample kind="Dialog" /> };
export const Drawer: Story = { render: () => <OverlayExample kind="Drawer" /> };
export const Menu: Story = { render: () => <OverlayExample kind="Menu" /> };
