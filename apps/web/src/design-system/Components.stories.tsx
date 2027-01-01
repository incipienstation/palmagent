import { ActionExample, BadgeExample, FieldExample, ListExample, OptionsExample, OverlayExample, SelectExample, SwitchExample } from "./ControlExamples";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, useRef } from "react";
import { Folder, ListTodo } from "lucide-react";
import { NavigationEntry, NavigationList } from "@/shared/ui/patterns/Navigation";
import { FormField } from "@/shared/ui/field";
import { SearchField as SearchInput } from "@/shared/ui/search-field";
import { SettingsGroup } from "../components/SettingsLayout";
import { Button as Action } from "@/shared/ui/button";
import { CodeBlock, CodeBlockContent } from "@/shared/ui/code-block";
import { CodeBlockToolbar } from "../components/CodeBlockToolbar";
import { Inline } from "@/shared/ui/primitives/layout";
import { Input as TextInput } from "@/shared/ui/input";
import { Spinner } from "@/shared/ui/spinner";
import { Skeleton } from "@/shared/ui/skeleton";
import { Progress } from "@/shared/ui/progress";
import { Example, Flag } from "./Example";
import { SlidingToggleGroup, ToggleGroup as Group, ToggleGroupItem } from "@/shared/ui/toggle-group";
import { Preview } from "./Preview";
import { typeStyle } from "@/shared/ui/tokens/foundations";

const meta = { title: "PDS/Components", id: "pds-components", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj;

const source = 'const task = { title: "Review changes", status: "Running", space: "Workspace" };';

function ControlStates() {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState("Tasks");
  const [view, setView] = useState("Open");
  const [wrap, setWrap] = useState(false);
  const [title, setTitle] = useState("Review changes");
  const [action, setAction] = useState("");
  return <Preview title="Control states">
    <SettingsGroup label="Navigation">
      <NavigationList className="grid gap-1">
        <SearchInput inputRef={search} compact label="Search views" clearLabel="Clear search" value={query} onChange={setQuery} />
        {[{ label: "Tasks", Icon: ListTodo }, { label: "Spaces", Icon: Folder }]
          .filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase())).map(({ label, Icon }) =>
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
      <FormField label="Task title" description="Ready to save" error={!title.trim() && "Enter a task title."}>
        <TextInput value={title} onChange={event => { setTitle(event.target.value); setAction(""); }} placeholder="Task title" />
      </FormField>
    </SettingsGroup>
    <SettingsGroup label="Actions">
      <Inline wrap>
        <Action disabled={!title.trim()} onClick={() => setAction("Saved")}>Save</Action>
        <Action variant="secondary" onClick={() => setAction("Cancelled")}>Cancel</Action>
        <Action variant="destructive" onClick={() => setAction("Removed")}>Remove</Action>
        <Action variant="outline" pending>Save changes</Action>
      </Inline>
      <output className={typeStyle.detail}>{action}</output>
    </SettingsGroup>
  </Preview>;
}

function LoadingExample() {
  const [count, setCount] = useState(2);
  return <Example title="Loading" usage="Match the indicator to the work. Reserve a row while reading, keep controls stable and use measured progress for known totals."
    code={`<>
  <div role="status"><Spinner />Connecting…</div>
  <Skeleton className="h-3 w-32" />
  <Progress value={${count}} max={5} aria-label="Files" />
</>`}
    properties={{ value: "Report completed work.", max: "Supply a total in the same units.", "aria-label": "Name the progress indicator." }}>
    <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />Connecting…</div>
    <div role="status" aria-label="Loading a task" className="flex items-center justify-between gap-4 py-3">
      <Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-12" />
    </div>
    <Inline wrap justify="between">
      <span className="text-sm tabular-nums">{count} of 5 files</span>
      <Action variant="outline" onClick={() => setCount(count === 5 ? 0 : count + 1)}>{count === 5 ? "Reset" : "Next file"}</Action>
    </Inline>
    <Progress value={count} max={5} aria-label="Files" />
  </Example>;
}

export const Loading: Story = { render: () => <LoadingExample /> };
export const States: Story = { render: () => <ControlStates /> };

export const Button: Story = { args: { variant: "default", size: "default", shape: "control", disabled: false, pending: false }, render: () => <ActionExample /> };
export const IconButton: Story = { args: { variant: "ghost", size: "lg", shape: "pill", disabled: false, pending: false }, render: () => <ActionExample icon /> };
export const Input: Story = { render: () => <FieldExample /> };
export const Textarea: Story = { render: () => <FieldExample multiline /> };
export const Select: Story = { args: { variant: "field", disabled: false }, render: () => <SelectExample /> };
export const Switch: Story = { render: () => <SwitchExample /> };
export const Badge: Story = { render: () => <BadgeExample /> };
export const List: Story = { render: () => <ListExample /> };
export const ListItem: Story = { render: () => <ListExample single /> };
export const Tabs: Story = { render: () => <OptionsExample tabs /> };
export const ToggleGroup: Story = { render: () => <OptionsExample /> };
export const Dialog: Story = { render: () => <OverlayExample kind="Dialog" /> };
export const Drawer: Story = { render: () => <OverlayExample kind="Drawer" /> };
export const Menu: Story = { render: () => <OverlayExample kind="Menu" /> };

function SearchExample() {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("Review");
  const [compact, setCompact] = useState(false);
  return <Example title="SearchField" usage="Use a single search field for an in-place filter. Clearing the query keeps focus in the field."
    code={'<SearchField inputRef={input} label="Search tasks" clearLabel="Clear search"\n  value={query} onChange={setQuery} />'}
    properties={{ label: "Name the list being searched.", clearLabel: "Name the clear button.", inputRef: "Use a ref to restore focus.", compact: "Use in a navigation panel that handles its own keyboard shortcuts." }}
    controls={<Flag label="Compact" value={compact} change={setCompact} />}>
    <SearchInput inputRef={input} label="Search tasks" clearLabel="Clear search" value={query} onChange={setQuery} compact={compact} />
  </Example>;
}

export const SearchField: Story = { render: () => <SearchExample /> };
