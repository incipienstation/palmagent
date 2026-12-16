import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Folder } from "lucide-react";
import { SettingsCard, SettingsGroup } from "../components/SettingsLayout";
import { cn } from "../lib/utils";
import { Preview } from "./Preview";
import { controlSize, iconSize, radius, spacing, typeStyle } from "./tokens/foundations";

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

export const Overview: Story = {
  render: () => <Preview title="Foundations">
    <Scale title="Typography" roles={typeStyle}
      measure={s => `${s.fontSize} / ${s.lineHeight} · ${s.fontWeight}`}
      sample={style => <span className={style}>New task</span>} />
    <Scale title="Spacing" roles={spacing}
      measure={(s, name) => name === "inset" ? s.paddingInlineStart : s.columnGap}
      sample={(style, name) => <div className={cn("flex bg-accent", style)} aria-hidden>
        <span className="size-5 bg-primary" />
        {name !== "inset" && <span className="size-5 bg-primary" />}
      </div>} />
    <Scale title="Corner radius" roles={radius}
      measure={(s, name) => name === "pill" ? "Full" : s.borderRadius}
      sample={style => <div className={cn("h-12 w-20 border-2 border-indicator bg-accent", style)} />} />
    <Scale title="Icons" roles={iconSize} measure={s => s.width}
      sample={style => <Folder className={style} aria-hidden />} />
    <Scale title="Control sizes" roles={controlSize}
      measure={(s, name) => name === "row" ? `Min. ${s.minHeight}` : name === "touch" ? `${s.width} × ${s.height}` : s.height}
      sample={(style, name) => <div className={cn("grid place-items-center border border-dashed border-indicator bg-accent", style,
        name === "touch" ? radius.pill : "w-20 rounded-xl")}><Folder className={iconSize.row} aria-hidden /></div>} />
  </Preview>,
};
