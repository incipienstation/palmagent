import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Folder, Inbox, Plus } from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { cn } from "../lib/utils";
import { Flag } from "./Example";
import { Preview } from "./Preview";
import { Item } from "./primitives/Item";
import { Inline, Stack, Surface, Text } from "./primitives/layout";
import { controlSize, densities, elevation, iconSize, indicator, motion, radius, spacing, typeStyle } from "./tokens/foundations";

const meta = { title: "PDS/Foundations", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function Page({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return <Preview title={title} wide>
    <p className={cn(typeStyle.detail, "max-w-prose text-muted-foreground")}>{intro}</p>
    {children}
  </Preview>;
}

type Measure = (style: CSSStyleDeclaration, sample: Element) => string;

function Specimen({ token, hint, measure, children }: {
  token: string; hint: string; measure?: Measure; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  useLayoutEffect(() => {
    const sample = ref.current?.firstElementChild;
    if (!sample || !measure) return;
    const read = () => setValue(measure(getComputedStyle(sample), sample));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(sample);
    // Changing motion preferences does not resize the sample.
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener("change", read);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", read);
    };
  }, [measure]);
  return <div className="grid min-w-0 items-center gap-3 py-4 sm:grid-cols-[2fr_3fr] sm:gap-6">
    <Stack gap="related">
      <code className={cn(typeStyle.code, "wrap-anywhere")}>{token}</code>
      <Text variant="detail" muted>{hint}</Text>
      {value && <Text variant="caption" className="tabular-nums">{value}</Text>}
    </Stack>
    <div className="flex min-w-0 items-center wrap-anywhere" ref={ref}>{children}</div>
  </div>;
}

function Scale<K extends string>({ name, roles, hints, measure, sample }: {
  name: string; roles: Record<K, string>; hints: Record<NoInfer<K>, string>;
  measure?: (style: CSSStyleDeclaration, key: K, sample: Element) => string;
  sample: (style: string, key: K) => ReactNode;
}) {
  return <Surface asChild className="divide-y px-4">
    <section aria-label={name}>
      {(Object.keys(roles) as K[]).map(key => <Specimen key={key} token={name + "." + key} hint={hints[key]}
        measure={measure && ((style, element) => measure(style, key, element))}>
        {sample(roles[key], key)}
      </Specimen>)}
    </section>
  </Surface>;
}

function TypeScale() {
  const [text, setText] = useState("Project notes");
  return <Page title="Typography" intro="Choose a role by reading order. Each sample reports font size, line height and weight at the current text scale.">
    <Stack asChild gap="related">
      <label><Text variant="control">Sample text</Text>
        <Input value={text} placeholder="Project notes" onChange={e => setText(e.target.value)} />
      </label>
    </Stack>
    <Scale name="typeStyle" roles={typeStyle}
      hints={{ page: "Page heading", title: "Screen or sheet title", heading: "Section or dialog title",
        body: "Reading text and settings labels", control: "Button or tab label", detail: "Supporting text or list value",
        caption: "Short category label", note: "Secondary row description", code: "Code or token name" }}
      measure={s => [s.fontSize, s.lineHeight, s.fontWeight].join(" · ")}
      sample={style => <span className={cn("min-w-0 whitespace-pre-wrap", style)}>{text || "Project notes"}</span>} />
  </Page>;
}
export const Typography: Story = { render: () => <TypeScale /> };

export const Spacing: Story = {
  render: () => <Page title="Spacing" intro="Set gaps on the parent. The tinted space between bars shows a gap. Inset adds space on both outer edges.">
    <Scale name="spacing" roles={spacing}
      hints={{ tight: "Two lines of a row", related: "Label and hint", compact: "Adjacent controls", row: "Icon and label",
        group: "Contents of a panel", section: "Separate groups", inset: "Horizontal padding" }}
      measure={(s, key) => key === "inset" ? s.paddingInlineStart : s.columnGap}
      sample={(style, key) => <div className={cn("flex w-full max-w-48 bg-accent", style)} aria-hidden>
        <span className="h-7 flex-1 rounded-sm bg-primary" />
        {key !== "inset" && <span className="h-7 flex-1 rounded-sm bg-primary" />}
      </div>} />
  </Page>,
};

export const Radius: Story = {
  render: () => <Page title="Radius" intro="Use a smaller radius for nested elements. Reserve fully rounded edges for circular controls and short chips.">
    <Scale name="radius" roles={radius}
      hints={{ small: "Nested selection", row: "List row", control: "Button or field", surface: "Grouped content",
        overlay: "Menu or picker", panel: "Dialog or sheet", pill: "Chip or icon button" }}
      measure={(s, key) => key === "pill" ? "Full" : s.borderTopLeftRadius}
      sample={style => <div className={cn("h-16 w-36 border-2 border-indicator bg-accent", style)} />} />
  </Page>,
};

export const Icon: Story = {
  render: () => <Page title="Icon" intro="Match the glyph to the surrounding text. Give standalone actions a separate hit area and an accessible name.">
    <Scale name="iconSize" roles={iconSize}
      hints={{ inline: "Alongside text", row: "Leading row icon", action: "Prominent action" }}
      measure={s => s.width}
      sample={style => <><Folder className={style} aria-hidden /><Inbox className={cn(style, "mx-4")} aria-hidden /><Plus className={style} aria-hidden /></>} />
  </Page>,
};

function isSquare(key: keyof typeof controlSize) {
  return key === "touch" || key === "icon" || key === "compactIcon";
}

export const Size: Story = {
  render: () => <Page title="Size" intro="Use the default button or touch target for primary actions. Minimum heights let long labels wrap without clipping.">
    <Scale name="controlSize" roles={controlSize}
      hints={{ mini: "Small inline action", compact: "Dense toolbar", button: "Default field or action",
        large: "Prominent action", compactIcon: "Compact icon button", icon: "Toolbar icon button",
        touch: "Standalone icon button", target: "Flexible control", row: "Density-aware list item" }}
      measure={(s, key) => key === "row" || key === "target" ? "Min. " + s.minHeight : isSquare(key) ? s.width + " × " + s.height : s.height}
      sample={(style, key) => <div className={cn("grid place-items-center border border-dashed border-indicator bg-accent", style,
        isSquare(key) ? radius.pill : [radius.control, "w-32"])}><Plus className={iconSize.inline} aria-hidden /></div>} />
  </Page>,
};

function DensityScale() {
  const [details, setDetails] = useState(false);
  const hints = { compact: "Navigation and session lists", default: "General lists", comfortable: "Settings and preferences" };
  return <Page title="Density" intro="Compare the same item at each density. Compact rows keep a 44px minimum at the default text scale on touch screens.">
    <Flag label="Show descriptions" value={details} change={setDetails} />
    <section className="divide-y">
      {densities.map(density => <Specimen key={density} token={'density="' + density + '"'} hint={hints[density]}
        measure={(_, surface) => {
          const item = getComputedStyle(surface.querySelector("[data-slot=item]")!);
          const icon = getComputedStyle(surface.querySelector("svg")!);
          return "Min. " + item.minHeight + " · gap " + item.columnGap + " · inset " + item.paddingInlineStart + " · icon " + icon.width;
        }}>
        <Surface density={density} className="flex w-full">
          <Item start={<Folder />} label="Workspace" description={details && "Shared notes and drafts"} />
        </Surface>
      </Specimen>)}
    </section>
  </Page>;
}
export const Density: Story = { render: () => <DensityScale /> };

function MotionScale() {
  const [on, setOn] = useState(true);
  return <Page title="Motion" intro="Toggle the examples together. Durations follow the device’s reduced motion preference.">
    <Flag label="Preview transition" value={on} change={setOn} />
    <Scale name="motion" roles={motion}
      hints={{ feedback: "State or color change", slide: "Change of position", reveal: "Menu or dialog appearance" }}
      measure={s => Math.round(parseFloat(s.transitionDuration) * 1000) + "ms"}
      sample={(style, key) => <div className={cn(style, "h-9 w-24", radius.pill,
        key === "slide" && ["w-9 bg-primary transition-transform", on && "translate-x-20"],
        key === "feedback" && ["transition-colors", on ? "bg-primary" : "bg-muted-foreground"],
        key === "reveal" && ["bg-primary transition-opacity", !on && "opacity-20"])} />} />
  </Page>;
}
export const Motion: Story = { render: () => <MotionScale /> };

export const Elevation: Story = {
  render: () => <Page title="Elevation" intro="Use the lowest elevation that separates a surface from its surroundings. Compare the same surface in both themes.">
    <Scale name="elevation" roles={elevation}
      hints={{ flat: "Inline content", raised: "Floating controls", overlay: "Menu or picker", panel: "Modal dialog or drawer" }}
      sample={style => <div className={cn(style, radius.control, "my-2 h-16 w-full max-w-48 border bg-popover")} />} />
  </Page>,
};

function InteractionScale() {
  const [active, setActive] = useState("Tasks");
  return <Page title="Interaction" intro="Selection persists when focus moves. Use Tab to move focus and Space to change the selection.">
    <Inline wrap>
      {["Tasks", "Spaces"].map(label => <Button key={label} variant={active === label ? "selected" : "ghost"}
        aria-pressed={active === label} onClick={() => setActive(label)}>{label}</Button>)}
      <Button disabled>Unavailable</Button>
    </Inline>
    <Scale name="indicator" roles={indicator}
      hints={{ focus: "Focus outside a control", inset: "Focus within a clipped row", edge: "Selected list row", line: "Selected tab or icon" }}
      measure={(s, key, el) => {
        if (key === "focus" || key === "inset") return s.outlineWidth + " · offset " + s.outlineOffset;
        const marker = getComputedStyle(el, "::after");
        return key === "edge" ? marker.borderInlineStartWidth : marker.borderBottomWidth;
      }}
      sample={style => <div className={cn(style, radius.row, controlSize.button, "grid w-32 place-items-center bg-accent text-accent-foreground")}>
        <Text variant="control">Tasks</Text>
      </div>} />
  </Page>;
}
export const Interaction: Story = { render: () => <InteractionScale /> };

function OverviewPage() {
  const [enabled, setEnabled] = useState(true);
  return <Page title="Foundations" intro="Start with a role. Shared components apply the same scales to typography, layout and interaction.">
    <section className={cn(spacing.group, "grid sm:grid-cols-2")}>
      <Stack gap="compact">
        <Text variant="heading">Typography</Text>
        <Surface className={cn(spacing.related, "grid flex-1 p-4")}>
          <Text variant="title">Project notes</Text>
          <Text>Review the new sidebar</Text>
          <Text variant="detail" muted>Updated today</Text>
        </Surface>
      </Stack>
      <Stack gap="compact">
        <Text variant="heading">Icon, size and density</Text>
        <Surface density="comfortable">
          <Item as="div" start={<Folder />} label="Workspace" description="Shared notes and drafts" />
          <Item as="div" start={<Inbox />} label="Inbox" value="3 tasks" />
        </Surface>
      </Stack>
      <Stack>
        <Text variant="heading">Spacing, radius and elevation</Text>
        <Surface className="p-4">
          <Stack gap="row" className={cn(radius.overlay, elevation.overlay, "border bg-popover p-4")}>
            <Text variant="control">New task</Text>
            <Text variant="detail" muted>Choose a workspace</Text>
          </Stack>
        </Surface>
      </Stack>
      <Stack>
        <Text variant="heading">Motion and interaction</Text>
        <Surface className="flex flex-1 flex-col justify-center gap-3 p-4">
          <Flag label="Notifications" value={enabled} change={setEnabled} />
          <Text variant="detail" muted>{enabled ? "Notify me when a task finishes." : "Notifications are paused."}</Text>
        </Surface>
      </Stack>
    </section>
  </Page>;
}
export const Overview: Story = { render: () => <OverviewPage /> };
