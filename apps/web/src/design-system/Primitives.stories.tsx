import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ChevronRight, Folder, Inbox, MessageSquare } from "lucide-react";
import { Switch } from "../components/ui/switch";
import { Divider as Rule } from "./primitives/Divider";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import * as LayoutUI from "./primitives/layout";
import { Item as Row } from "./primitives/Item";
import { DensityPicker } from "./DensityPicker";
import { Choice, Example, Flag } from "./Example";
import { Preview } from "./Preview";
import { gaps, iconSize, typeStyle, type Density } from "./tokens/foundations";

function Playground() {
  const [density, setDensity] = useState<Density>("default");
  const [details, setDetails] = useState(true);
  const [size, setSize] = useState<keyof typeof iconSize>("row");
  return <Preview title="Layout primitives">
    <DensityPicker value={density} onChange={setDensity} />
    <LayoutUI.Inline asChild className="justify-between">
      <label><LayoutUI.Text variant="control">Show descriptions</LayoutUI.Text><Switch checked={details} onCheckedChange={setDetails} /></label>
    </LayoutUI.Inline>
    <LayoutUI.Stack asChild>
      <section>
        <LayoutUI.Text variant="control" muted>Surface · Item · Divider</LayoutUI.Text>
        <LayoutUI.Surface density={density}>
          <Row start={<Folder />} label="Workspace" value="3 tasks"
            description={details && "Design tools"} />
          <Rule />
          <Row start={<Inbox />} label="Inbox" value="12 tasks"
            description={details && "Waiting for review"} />
          <Rule />
          <Row start={<MessageSquare />} label="Drafts" value="Saved on this device"
            description={details && "Last edited today"} />
        </LayoutUI.Surface>
      </section>
    </LayoutUI.Stack>
    <LayoutUI.Stack asChild>
      <section>
        <LayoutUI.Text variant="control" muted>Stack · Inline · Icon · Text</LayoutUI.Text>
        <ToggleGroup type="single" aria-label="Icon size" value={size}
          onValueChange={value => { if (value === "inline" || value === "row" || value === "action") setSize(value); }}>
          <ToggleGroupItem value="inline">Inline</ToggleGroupItem>
          <ToggleGroupItem value="row">Row</ToggleGroupItem>
          <ToggleGroupItem value="action">Action</ToggleGroupItem>
        </ToggleGroup>
        <LayoutUI.Surface className="p-4">
          <LayoutUI.Inline gap="row">
            <LayoutUI.Icon icon={Folder} size={size} />
            <LayoutUI.Stack gap="related" className="flex-1">
              <LayoutUI.Text variant="control">Project notes</LayoutUI.Text>
              <LayoutUI.Text variant="detail" muted>Updated today</LayoutUI.Text>
            </LayoutUI.Stack>
            <LayoutUI.Icon icon={ChevronRight} size={size} />
          </LayoutUI.Inline>
        </LayoutUI.Surface>
      </section>
    </LayoutUI.Stack>
  </Preview>;
}

const meta = { title: "PDS/Primitives", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
export const Layout: StoryObj<typeof meta> = { render: () => <Playground /> };

type Story = StoryObj<typeof meta>;

const typeOptions = Object.keys(typeStyle) as (keyof typeof typeStyle)[];
const gapOptions = ["none", ...Object.keys(gaps)] as LayoutUI.Gap[];

function TypeExample() {
  const [variant, setVariant] = useState<keyof typeof typeStyle>("title");
  const [muted, setMuted] = useState(false);
  return <Example title="Text" usage="Keep labels and supporting copy consistent. Use a heading element for document structure."
    controls={<><Choice label="Variant" options={typeOptions} value={variant} change={setVariant} />
      <Flag label="Muted" value={muted} change={setMuted} /></>}
    code={`<Text variant="${variant}"${muted ? " muted" : ""}>Project notes</Text>`}
    properties={{ variant: "Choose a reading role. Body is the default.", muted: "Use secondary ink for supporting text." }}>
    <LayoutUI.Text variant={variant} muted={muted}>Project notes</LayoutUI.Text>
  </Example>;
}

function IconExample() {
  const [size, setSize] = useState<keyof typeof iconSize>("row");
  return <Example title="Icon" usage="Add a decorative glyph to an existing label. Give an icon-only action its accessible name on the button."
    controls={<Choice label="Size" options={["inline", "row", "action"]} value={size} change={setSize} />}
    code={`<Icon icon={Folder} size="${size}" />`}
    properties={{ icon: "A Lucide component.", size: "Inline, row or action. Row is the default." }}>
    <LayoutUI.Inline>{[Folder, Inbox, MessageSquare].map((icon, i) => <LayoutUI.Icon key={i} icon={icon} size={size} />)}</LayoutUI.Inline>
  </Example>;
}

function FlowExample({ inline = false }: { inline?: boolean }) {
  const [gap, setGap] = useState<LayoutUI.Gap>("compact");
  const name = inline ? "Inline" : "Stack";
  const children = ["Design", "Research", "Development"].map(label =>
    <LayoutUI.Surface key={label} className="p-3 text-sm">{label}</LayoutUI.Surface>);
  return <Example title={name} usage={inline ? "Group peers horizontally. Let them wrap on a narrow screen." : "Set vertical rhythm once for a group of related controls."}
    controls={<Choice label="Gap" options={gapOptions} value={gap} change={setGap} />}
    code={`<${name} gap="${gap}"${inline ? " wrap" : ""}>{children}</${name}>`}
    properties={{ gap: "Space between siblings. Compact is the default.", density: "Row density inherited by child items.",
      asChild: "Apply the flow to one existing element.", ...(inline ? { wrap: "Allow multiple lines." } : {}) }}>
    {inline ? <LayoutUI.Inline wrap gap={gap}>{children}</LayoutUI.Inline> : <LayoutUI.Stack gap={gap}>{children}</LayoutUI.Stack>}
  </Example>;
}

function DividerExample() {
  const [vertical, setVertical] = useState(false);
  return <Example title="Divider" usage="Separate neighboring groups within a surface. Match the orientation to the flow."
    controls={<Flag label="Vertical" value={vertical} change={setVertical} />}
    code={`<Divider orientation="${vertical ? "vertical" : "horizontal"}" />`}
    properties={{ orientation: "Horizontal or vertical. A vertical divider needs a parent with height.", decorative: "Defaults to true. Set false for a meaningful separator." }}>
    <div className={vertical ? "flex h-12 items-center gap-3" : "grid gap-3"}>Pinned<Rule orientation={vertical ? "vertical" : "horizontal"} />Recent</div>
  </Example>;
}

function RowExample({ surface = false }: { surface?: boolean }) {
  const [density, setDensity] = useState<Density>("default");
  const [detail, setDetail] = useState(true);
  return <Example title={surface ? "Surface" : "Item"}
    usage={surface ? "Group related rows with one shared background and corner radius." : "Place a label and optional supporting content inside a host that owns interaction and focus."}
    controls={<><DensityPicker value={density} onChange={setDensity} />
      <Flag label="Description" value={detail} change={setDetail} /></>}
    code={surface ? `<Surface density="${density}">{children}</Surface>` :
      `<Item start={<Folder />} label="Workspace"${detail ? ' description="Shared notes"' : ''} value="3 tasks" />`}
    properties={surface ? { density: "Compact, default or comfortable. Descendant items inherit this value.", asChild: "Apply the surface styling to one child." } :
      { start: "Leading icon or media.", label: "Required primary content.", description: "Supporting line below the label.", value: "Moves under the label when space is limited.", end: "Trailing status or control.", truncate: "Keep each line compact in navigation.", inset: "Set false when the parent supplies padding.", as: "Use span inside buttons or div for block content." }}>
    <LayoutUI.Surface density={density}>
      <Row start={<Folder />} label="Workspace" description={detail && "Shared notes"} value="3 tasks" />
      {surface && <><Rule /><Row start={<Inbox />} label="Inbox" value="12 tasks" /></>}
    </LayoutUI.Surface>
  </Example>;
}

export const Text: Story = { render: () => <TypeExample /> };
export const Icon: Story = { render: () => <IconExample /> };
export const Stack: Story = { render: () => <FlowExample /> };
export const Inline: Story = { render: () => <FlowExample inline /> };
export const Surface: Story = { render: () => <RowExample surface /> };
export const Divider: Story = { render: () => <DividerExample /> };
export const Item: Story = { render: () => <RowExample /> };
