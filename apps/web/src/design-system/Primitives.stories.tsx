import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { CircleCheck, ChevronRight, Folder, Inbox, MessageSquare } from "lucide-react";
import { Switch } from "@/shared/ui/switch";
import { Divider as Rule } from "@/shared/ui/primitives/Divider";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import * as LayoutUI from "@/shared/ui/primitives/layout";
import { Item as Row } from "@/shared/ui/primitives/Item";
import { DensityPicker } from "./DensityPicker";
import { Choice, Example, Flag } from "./Example";
import { Preview } from "./Preview";
import { elevation, radius, gaps, iconSize, typeStyle, type Density } from "@/shared/ui/tokens/foundations";

function Playground() {
  const [density, setDensity] = useState<Density>("default");
  const [details, setDetails] = useState(true);
  const [size, setSize] = useState<keyof typeof iconSize>("row");
  return <Preview title="Layout primitives">
    <DensityPicker value={density} onChange={setDensity} />
    <LayoutUI.Inline asChild justify="between">
      <label><LayoutUI.Text variant="control">Show descriptions</LayoutUI.Text><Switch checked={details} onCheckedChange={setDetails} /></label>
    </LayoutUI.Inline>
    <LayoutUI.Stack asChild>
      <section>
        <LayoutUI.Text variant="control" tone="muted">Surface · Item · Divider</LayoutUI.Text>
        <LayoutUI.Surface density={density}>
          <Row start={<Folder />} label="Workspace" value="3 tasks"
            description={details && "Design tools"} />
          <Rule inset="content" />
          <Row start={<Inbox />} label="Inbox" value="12 tasks"
            description={details && "Waiting for review"} />
          <Rule inset="content" />
          <Row start={<MessageSquare />} label="Drafts" value="Saved on this device"
            description={details && "Last edited today"} />
        </LayoutUI.Surface>
      </section>
    </LayoutUI.Stack>
    <LayoutUI.Stack asChild>
      <section>
        <LayoutUI.Text variant="control" tone="muted">Stack · Inline · Icon · Text</LayoutUI.Text>
        <ToggleGroup type="single" aria-label="Icon size" value={size}
          onValueChange={value => { if (value === "inline" || value === "row" || value === "action") setSize(value); }}>
          <ToggleGroupItem value="inline">Inline</ToggleGroupItem>
          <ToggleGroupItem value="row">Row</ToggleGroupItem>
          <ToggleGroupItem value="action">Action</ToggleGroupItem>
        </ToggleGroup>
        <LayoutUI.Surface padding="group">
          <LayoutUI.Inline gap="row">
            <LayoutUI.Icon icon={Folder} size={size} />
            <LayoutUI.Stack gap="related" className="flex-1">
              <LayoutUI.Text variant="control">Project notes</LayoutUI.Text>
              <LayoutUI.Text variant="detail" tone="muted">Updated today</LayoutUI.Text>
            </LayoutUI.Stack>
            <LayoutUI.Icon icon={ChevronRight} size={size} />
          </LayoutUI.Inline>
        </LayoutUI.Surface>
      </section>
    </LayoutUI.Stack>
  </Preview>;
}

const meta = { title: "PDS/Components/Layout", id: "pds-primitives", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
export const Layout: StoryObj<typeof meta> = { render: () => <Playground /> };

type Story = StoryObj<typeof meta>;

function keys<T extends object>(map: T) {
  return Object.keys(map) as (keyof T & string)[];
}
const gapOptions = ["none", ...keys(gaps)] as const;
const limits = { auto: undefined, "1": 1, "2": 2, "3": 3 } as const;
const weightOptions = ["default", ...keys(LayoutUI.weights)] as const;

function TypeExample() {
  const [variant, setVariant] = useState<keyof typeof typeStyle>("title");
  const [tone, setTone] = useState<keyof typeof LayoutUI.tones>("strong");
  const [weight, setWeight] = useState<typeof weightOptions[number]>("default");
  const [lines, setLines] = useState<keyof typeof limits>("2");
  const [tabular, setTabular] = useState(false);
  const title = "Review 12 of 48 changes across all project workspaces";
  return <Example title="Text" usage="Choose the reading role and keep the document heading level independent of its appearance."
    controls={<>
      <Choice label="Variant" options={keys(typeStyle)} value={variant} change={setVariant} />
      <Choice label="Tone" options={keys(LayoutUI.tones)} value={tone} change={setTone} />
      <Choice label="Weight" options={weightOptions} value={weight} change={setWeight} />
      <Choice label="Lines" options={keys(limits)} value={lines} change={setLines} />
      <Flag label="Tabular numbers" value={tabular} change={setTabular} />
    </>}
    code={`<Text asChild variant="${variant}" tone="${tone}"${weight === "default" ? "" : ` weight="${weight}"`}${lines === "auto" ? "" : ` lines={${lines}}`}${tabular ? " tabular" : ""}>\n  <h2>${title}</h2>\n</Text>`}
    properties={{ variant: "Body by default. Each role sets size, line height and weight.", tone: "Inherit the parent’s color or select a semantic tone.",
      weight: "Override the role’s weight for emphasis.", lines: "Limit visible lines to 1, 2 or 3. Omit for natural wrapping.",
      tabular: "Keep digits aligned as numbers change.", asChild: "Style one semantic child in place of a span." }}>
    <LayoutUI.Text asChild variant={variant} tone={tone} weight={weight === "default" ? undefined : weight}
      lines={limits[lines]} tabular={tabular}><h2>{title}</h2></LayoutUI.Text>
  </Example>;
}

function IconExample() {
  const [size, setSize] = useState<keyof typeof iconSize>("action");
  const [tone, setTone] = useState<keyof typeof LayoutUI.tones>("success");
  const [stroke, setStroke] = useState<"1.5" | "2" | "2.5">("2");
  const [named, setNamed] = useState(false);
  return <Example title="Icon" usage="Name a standalone status icon. When text already conveys its meaning, keep the icon decorative."
    controls={<>
      <Choice label="Size" options={keys(iconSize)} value={size} change={setSize} />
      <Choice label="Tone" options={keys(LayoutUI.tones)} value={tone} change={setTone} />
      <Choice label="Stroke width" options={["1.5", "2", "2.5"]} value={stroke} change={setStroke} />
      <Flag label="Standalone icon" value={named} change={setNamed} />
    </>}
    code={`<Inline justify="center">
  <Icon icon={CircleCheck} size="${size}" tone="${tone}"
    strokeWidth={${stroke}}${named ? ' aria-label="Completed"' : ""} />${named ? "" : "\n  <Text>Completed</Text>"}
</Inline>`}
    properties={{ icon: "A Lucide glyph.", size: "Inline, row or action. Row is the default.", strokeWidth: "Stroke width of the source glyph.",
      tone: "Use the same semantic tones as Text.", "aria-label": "Supply a name or aria-labelledby for a meaningful image. Name icon-only buttons on the button itself." }}>
    <LayoutUI.Inline justify="center">
      <LayoutUI.Icon icon={CircleCheck} size={size} tone={tone} strokeWidth={Number(stroke)} aria-label={named ? "Completed" : undefined} />
      {!named && <LayoutUI.Text>Completed</LayoutUI.Text>}
    </LayoutUI.Inline>
  </Example>;
}

function FlowExample({ inline = false }: { inline?: boolean }) {
  const name = inline ? "Inline" : "Stack";
  const [gap, setGap] = useState<LayoutUI.Gap>("compact");
  const [align, setAlign] = useState<keyof typeof LayoutUI.alignments>(inline ? "center" : "stretch");
  const [justify, setJustify] = useState<keyof typeof LayoutUI.justifications>("start");
  const [wrap, setWrap] = useState(true);
  const [breakpoint, setBreakpoint] = useState<"never" | "sm" | "md">("never");
  const children = ["New", "In use", "Done"].map((label, i) =>
    <LayoutUI.Surface key={label} padding="tight" radius="small" className="wrap-anywhere">
      <LayoutUI.Text variant={i === 0 ? "heading" : "body"}>{label}</LayoutUI.Text>
    </LayoutUI.Surface>);
  const behavior = inline ? (wrap ? " wrap" : "") : (breakpoint === "never" ? "" : ` horizontalAt="${breakpoint}"`);
  return <Example title={name} usage={inline ? "Group peers horizontally. Allow wrapping when controls compete for room." : "Group related content vertically and switch to a row at a wider viewport."}
    controls={<>
      <Choice label="Gap" options={gapOptions} value={gap} change={setGap} />
      <Choice label="Align" options={keys(LayoutUI.alignments)} value={align} change={setAlign} />
      <Choice label="Justify" options={keys(LayoutUI.justifications)} value={justify} change={setJustify} />
      {inline ? <Flag label="Wrap" value={wrap} change={setWrap} /> :
        <Choice label="Horizontal at" options={["never", "sm", "md"]} value={breakpoint} change={setBreakpoint} />}
    </>}
    code={`<${name} gap="${gap}" align="${align}" justify="${justify}"${behavior}>{children}</${name}>`}
    properties={{ gap: "Spacing between siblings.", align: "Position across the flow.", justify: "Distribute space along the flow.",
      density: "Row density inherited by child items.", asChild: "Apply the layout to a single existing element.",
      ...(inline ? { wrap: "Continue onto another line when needed." } : { horizontalAt: "Switch from a column to a row at sm or md viewport width." }) }}>
    {inline ? <LayoutUI.Inline wrap={wrap} align={align} justify={justify} gap={gap}>{children}</LayoutUI.Inline> :
      <LayoutUI.Stack horizontalAt={breakpoint === "never" ? undefined : breakpoint} align={align}
        justify={justify} gap={gap} className="min-h-44">{children}</LayoutUI.Stack>}
  </Example>;
}

function SurfaceExample() {
  const [variant, setVariant] = useState<keyof typeof LayoutUI.fills>("card");
  const [padding, setPadding] = useState<LayoutUI.Gap>("row");
  const corners = ["none", ...keys(radius).filter(key => key !== "nested")] as const;
  const [corner, setCorner] = useState<typeof corners[number]>("surface");
  const [level, setLevel] = useState<keyof typeof elevation>("flat");
  const [bordered, setBordered] = useState(false);
  return <Example title="Surface" usage="Group related content. Choose a background and its matching text color, then add separation where needed."
    controls={<>
      <Choice label="Variant" options={keys(LayoutUI.fills)} value={variant} change={setVariant} />
      <Choice label="Padding" options={gapOptions} value={padding} change={setPadding} />
      <Choice label="Radius" options={corners} value={corner} change={setCorner} />
      <Choice label="Elevation" options={keys(elevation)} value={level} change={setLevel} />
      <Flag label="Border" value={bordered} change={setBordered} />
    </>}
    code={`<Surface variant="${variant}" padding="${padding}" radius="${corner}" elevation="${level}"${bordered ? " bordered" : ""}>\n  {children}\n</Surface>`}
    properties={{ variant: "Card, canvas, popover or transparent plain.", padding: "An optional spacing role.", radius: "Corner role. Use nested within a nested-surface parent.",
      elevation: "Shadow depth independent of stacking order.", bordered: "Add a subtle outline.", density: "Scope the size of child items.", asChild: "Style one semantic child." }}>
    <LayoutUI.Surface variant={variant} padding={padding} radius={corner} elevation={level} bordered={bordered}>
      <LayoutUI.Stack gap="related" className="wrap-anywhere">
        <LayoutUI.Text variant="control">Project notes</LayoutUI.Text>
        <LayoutUI.Text variant="detail" tone="muted">Last edited today</LayoutUI.Text>
      </LayoutUI.Stack>
    </LayoutUI.Surface>
  </Example>;
}

function DividerExample() {
  const [vertical, setVertical] = useState(false);
  const [inset, setInset] = useState<"none" | "row" | "content">("content");
  const [strength, setStrength] = useState<"default" | "strong">("default");
  const [decorative, setDecorative] = useState(true);
  const spacing = vertical && inset === "content" ? "row" : inset;
  const direction = vertical ? "vertical" : "horizontal";
  const rule = <Rule orientation={direction} inset={spacing} strength={strength} decorative={decorative} />;
  return <Example title="Divider" usage="Align horizontal rules with the row edge or the text after its icon."
    controls={<>
      <Flag label="Vertical" value={vertical} change={setVertical} />
      <Choice label="Inset" options={vertical ? ["none", "row"] : ["none", "row", "content"]} value={spacing} change={setInset} />
      <Choice label="Strength" options={["default", "strong"]} value={strength} change={setStrength} />
      <Flag label="Decorative" value={decorative} change={setDecorative} />
    </>}
    code={`<Divider orientation="${direction}" inset="${spacing}" strength="${strength}"${decorative ? "" : " decorative={false}"} />`}
    properties={{ orientation: "Horizontal or vertical. Give the vertical parent a height.", inset: "Row follows density. Content aligns with the label after a leading icon.",
      strength: "Default or strong border contrast.", decorative: "Turn off to expose a semantic separator." }}>
    <LayoutUI.Surface>
      {vertical ? <LayoutUI.Inline justify="center" className="h-16 wrap-anywhere">
        <LayoutUI.Text variant="control">Pinned</LayoutUI.Text>{rule}<LayoutUI.Text variant="control">Recent</LayoutUI.Text>
      </LayoutUI.Inline> : <>
        <Row start={<Folder />} label="Pinned" />{rule}<Row start={<Inbox />} label="Recent" />
      </>}
    </LayoutUI.Surface>
  </Example>;
}

function ItemExample() {
  const [density, setDensity] = useState<Density>("default");
  const [align, setAlign] = useState<"center" | "start">("center");
  const [lines, setLines] = useState<keyof typeof limits>("2");
  const [detail, setDetail] = useState(true);
  const [status, setStatus] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const label = "Project notifications";
  const description = "Mentions and replies in this Space";
  const state = enabled ? "On" : "Off";
  return <Example title="Item" usage="Arrange the label, details and status around one control. The switch owns keyboard focus."
    controls={<>
      <DensityPicker value={density} onChange={setDensity} />
      <Choice label="Align" options={["center", "start"]} value={align} change={setAlign} />
      <Choice label="Label lines" options={keys(limits)} value={lines} change={setLines} />
      <Flag label="Description" value={detail} change={setDetail} />
      <Flag label="Status" value={status} change={setStatus} />
    </>}
    code={`<Surface density="${density}">\n  <Item as="div" align="${align}" start={<Inbox />}\n    label="${label}"${lines === "auto" ? "" : ` labelLines={${lines}}`}${detail ? `\n    description="${description}"` : ""}${status ? '\n    status={enabled ? "On" : "Off"}' : ""}\n    end={<Switch aria-label="${label}" checked={enabled} onCheckedChange={setEnabled} />} />\n</Surface>`}
    properties={{ start: "Leading icon or media.", label: "Required primary content.", description: "Supporting copy below the label.", status: "A separate state below the description.",
      labelLines: "Limit the title to 1, 2 or 3 lines.", descriptionLines: "Limit the supporting copy independently.",
      value: "Moves below the title on narrow screens.", end: "Trailing icon or independent control.", align: "Center or align to the top of multiline rows.",
      inset: "Disable when the host supplies horizontal padding.", as: "Use span inside buttons and div for block content." }}>
    <LayoutUI.Surface density={density}>
      <Row as="div" align={align} start={<Inbox />} label={label} labelLines={limits[lines]}
        description={detail && description}
        status={status && <LayoutUI.Text variant="caption" tone={enabled ? "success" : "muted"}>{state}</LayoutUI.Text>}
        end={<Switch aria-label={label} checked={enabled} onCheckedChange={setEnabled} />} />
    </LayoutUI.Surface>
  </Example>;
}

export const Text: Story = { render: () => <TypeExample /> };
export const Icon: Story = { render: () => <IconExample /> };
export const Stack: Story = { render: () => <FlowExample /> };
export const Inline: Story = { render: () => <FlowExample inline /> };
export const Surface: Story = { render: () => <SurfaceExample /> };
export const Divider: Story = { render: () => <DividerExample /> };
export const Item: Story = { render: () => <ItemExample /> };
