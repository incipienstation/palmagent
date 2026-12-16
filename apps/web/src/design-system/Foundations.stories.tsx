import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Folder } from "lucide-react";
import { SettingsCard, SettingsGroup } from "../components/SettingsLayout";
import { cn } from "../lib/utils";
import { Item } from "./primitives/Item";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import { DensityPicker } from "./DensityPicker";
import { Preview } from "./Preview";
import { controlSize, iconSize, radius, spacing, typeStyle, type Density as DensityValue } from "./tokens/foundations";

const meta = { title: "PDS/Foundations", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

type Measure = (style: CSSStyleDeclaration, name: string) => string;

function Sample({ name, classes, measure, children }: {
  name: string; classes: string; measure: Measure; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  // Read the rendered size so the catalog tracks browser text scaling and theme changes.
  useLayoutEffect(() => {
    const sample = ref.current?.firstElementChild;
    if (!sample) return;
    const observer = new ResizeObserver(() => setValue(measure(getComputedStyle(sample), name)));
    observer.observe(sample);
    return () => observer.disconnect();
  }, [measure, name]);
  return <div className={cn("flex flex-wrap items-center justify-between py-3", spacing.compact)}>
    <div title={classes}>
      <div className={cn(typeStyle.control, "capitalize")}>{name}</div>
      <div className={cn(typeStyle.caption, "text-muted-foreground tabular-nums")}>{value}</div>
    </div>
    <div ref={ref} className="flex">{children}</div>
  </div>;
}

function Scale({ title, roles, sample, measure }: {
  title: string; roles: Record<string, string>; sample: (classes: string, name: string) => ReactNode; measure: Measure;
}) {
  return <SettingsGroup label={title}>
    <SettingsCard divided>
      {Object.entries(roles).map(([name, classes]) =>
        <Sample key={name} name={name} classes={classes} measure={measure}>{sample(classes, name)}</Sample>)}
    </SettingsCard>
  </SettingsGroup>;
}

const TypographyScale = () => <Scale title="Typography" roles={typeStyle}
      measure={s => `${s.fontSize} / ${s.lineHeight} · ${s.fontWeight}`}
      sample={style => <span className={style}>New task</span>} />;

export const Typography: Story = {
  render: () => <Preview title="Typography">
    <p className="text-sm text-muted-foreground">Choose the role by reading order. Values show font size, line height and weight at your current text scale.</p>
    <TypographyScale />
  </Preview>,
};

const SpacingScale = () => <Scale title="Spacing" roles={spacing}
      measure={(s, name) => name === "inset" ? s.paddingInlineStart : s.columnGap}
      sample={(style, name) => <div className={cn("flex bg-accent", style)} aria-hidden>
        <span className="size-5 bg-primary" />
        {name !== "inset" && <span className="size-5 bg-primary" />}
      </div>} />;

export const Spacing: Story = {
  render: () => <Preview title="Spacing">
    <p className="text-sm text-muted-foreground">Use related for a label and hint, row for adjacent controls and section between groups. Inset controls the space inside an edge.</p>
    <SpacingScale />
  </Preview>,
};

const RadiusScale = () => <Scale title="Corner radius" roles={radius}
      measure={(s, name) => name === "pill" ? "Full" : s.borderRadius}
      sample={style => <div className={cn("h-12 w-20 border-2 border-indicator bg-accent", style)} />} />;

export const Radius: Story = {
  render: () => <Preview title="Radius">
    <p className="text-sm text-muted-foreground">Use row for an item inside a surface, control for standalone actions and pill for circular controls.</p>
    <RadiusScale />
  </Preview>,
};

const IconScale = () => <Scale title="Icons" roles={iconSize} measure={s => s.width}
      sample={style => <Folder className={style} aria-hidden />} />;

export const Icon: Story = {
  render: () => <Preview title="Icon">
    <p className="text-sm text-muted-foreground">Use inline beside text, row beside a label and action for a prominent standalone glyph.</p>
    <IconScale />
  </Preview>,
};

const SizeScale = () => <Scale title="Control sizes" roles={controlSize}
      measure={(s, name) => name === "row" ? `Min. ${s.minHeight}` : name === "touch" ? `${s.width} × ${s.height}` : s.height}
      sample={(style, name) => <div className={cn("grid place-items-center border border-dashed border-indicator bg-accent", style,
        name === "touch" ? radius.pill : "w-20 rounded-xl")}><Folder className={iconSize.row} aria-hidden /></div>} />;

export const Size: Story = {
  render: () => <Preview title="Size">
    <p className="text-sm text-muted-foreground">Control dimensions set the initial hit area. Rows grow with content and inherit density from their list.</p>
    <SizeScale />
  </Preview>,
};

export const Overview: Story = {
  render: () => <Preview title="Foundations">
    <TypographyScale /><SpacingScale /><RadiusScale /><IconScale /><SizeScale />
  </Preview>,
};

function DensityScale() {
  const [density, setDensity] = useState<DensityValue>("default");
  return <Preview title="Density">
    <p className="text-sm text-muted-foreground">Use compact for scanning sessions, default for mixed lists and comfortable for settings. Touch screens retain a 44px minimum at the default text scale.</p>
    <DensityPicker value={density} onChange={setDensity} />
    <section className="rounded-2xl bg-card" data-pds-density={density}>
      <Item start={<Folder />} label="Workspace" />
      <Item start={<Folder />} label="Workspace" description="Shared notes and drafts" />
    </section>
    <div data-pds-density={density}>
      <Scale title="Minimum row height" roles={{ [density]: controlSize.row }}
        sample={style => <div className={cn(style, "w-16 rounded-xl bg-accent border border-indicator")} />}
        measure={s => s.minHeight} />
    </div>
  </Preview>;
}

export const Density: Story = { render: () => <DensityScale /> };

function MotionScale() {
  const [on, setOn] = useState(true);
  return <Preview title="Motion">
    <p className="text-sm text-muted-foreground">Use feedback for a color change and slide for a change of position. Both durations drop to zero when the device requests reduced motion.</p>
    <label className="flex items-center justify-between">Preview transition<Switch checked={on} onCheckedChange={setOn} /></label>
    <Scale title="Transition duration" roles={{ feedback: "transition-colors duration-(--pds-duration-feedback)", slide: "transition-transform duration-(--pds-duration-slide)" }}
      measure={style => style.transitionDuration}
      sample={(style, name) => <div className="w-20 rounded-full bg-accent p-1">
        <div className={cn("size-6 rounded-full bg-primary", style, name === "slide" && on && "translate-x-12",
          name === "feedback" && !on && "bg-muted-foreground")} />
      </div>} />
  </Preview>;
}

export const Motion: Story = { render: () => <MotionScale /> };

export const Elevation: Story = {
  render: () => <Preview title="Elevation">
    <p className="text-sm text-muted-foreground">Group related content on a surface. Reserve the overlay shadow for temporary menus and pickers above it.</p>
    <section className="flex flex-col gap-6 rounded-2xl bg-card p-5 text-sm">
      <div>Surface<div className="text-muted-foreground">--pds-fill-surface</div></div>
      <div className="rounded-2xl bg-popover p-4 shadow-(--pds-elevation-overlay)">
        Overlay<div className="text-muted-foreground wrap-anywhere">--pds-elevation-overlay</div>
      </div>
    </section>
  </Preview>,
};

function InteractionScale() {
  const [active, setActive] = useState("Tasks");
  return <Preview title="Interaction">
    <p className="text-sm text-muted-foreground">Selection persists when keyboard focus moves. Hover and press feedback lasts only while the pointer is interacting.</p>
    <SettingsGroup label="Selection and focus">
      {["Tasks", "Spaces"].map(label => <Button key={label} variant={active === label ? "selected" : "ghost"}
        aria-pressed={active === label} onClick={() => setActive(label)}>{label}</Button>)}
      <Button disabled>Unavailable</Button>
    </SettingsGroup>
    <Scale title="Indicators" roles={{ focus: "control-focus", selection: "selection-edge" }}
      measure={(style, name) => name === "focus" ? style.outlineWidth : style.getPropertyValue("--pds-selection-width")}
      sample={style => <div className={cn(style, "h-10 w-20 rounded-xl bg-accent")} />} />
  </Preview>;
}
export const Interaction: Story = { render: () => <InteractionScale /> };
