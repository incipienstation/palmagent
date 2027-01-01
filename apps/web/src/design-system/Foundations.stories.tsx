import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Bell, Folder, Inbox, Pencil, Plus } from "lucide-react";
import { Button } from "../components/ui/button";
import { RenameDialog } from "../components/RenameDialog";
import { SettingsAction, SettingsCard, SettingsSwitchRow } from "../components/SettingsLayout";
import { Input } from "../components/ui/input";
import { cn } from "../lib/utils";
import { foundationConfig, generateScales } from "./tokens/scales";
import { NavigationGestureProvider } from "../NavigationGestureProvider";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../components/ui/dialog";
import { Choice, Flag } from "./Example";
import { Preview, StoryLink } from "./Preview";
import { SearchField } from "../components/ui/search-field";
import { guides, pages, reviews } from "./catalog";
import { Item } from "./primitives/Item";
import { Inline, Stack, Surface, Text } from "./primitives/layout";
import { controlSize, densities, elevation, iconSize, indicator, motion, radius, radiusScale, spacing, typeStyle } from "./tokens/foundations";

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
      <Text variant="detail" tone="muted">{hint}</Text>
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
  const { typography } = foundationConfig;
  const [ratio, setRatio] = useState(typography.ratio);
  const variables = generateScales({ ...foundationConfig, typography: { ...typography, ratio } });
  return <Page title="Typography" intro={`Headings grow from a ${typography.base}px base. Line heights use two-pixel steps, with extra space for small descriptions. Compare size, line height and weight below.`}>
    <Inline wrap>
      <label className="grid min-w-0 flex-1 gap-1">
        <Text variant="control">Scale ratio · {ratio.toFixed(2)}</Text>
        <input type="range" min="1.15" max="1.35" step="0.01" value={ratio} aria-label="Scale ratio"
          onChange={e => setRatio(e.target.valueAsNumber)} className="w-full accent-primary" />
      </label>
      <Button variant="outline" onClick={() => setRatio(typography.ratio)}>Reset</Button>
    </Inline>
    <Stack asChild gap="related">
      <label><Text variant="control">Sample text</Text>
        <Input value={text} placeholder="Project notes" onChange={e => setText(e.target.value)} />
      </label>
    </Stack>
    <Scale name="typeStyle" roles={typeStyle}
      hints={{ page: "Page heading", title: "Screen or sheet title", heading: "Section or dialog title",
        reading: "Long text and settings labels", body: "Default body text", list: "Compact list title", field: "Editable text, larger on touch devices", control: "Button or tab label", detail: "Supporting text or list value",
        caption: "Short category label", note: "Secondary row description", code: "Code or token name" }}
      measure={s => [s.fontSize, s.lineHeight, s.fontWeight].join(" · ")}
      sample={style => <span style={variables as CSSProperties} className={cn("min-w-0 whitespace-pre-wrap", style)}>{text || "Project notes"}</span>} />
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

function CornerScale() {
  const [inset, setInset] = useState(1);
  return <Page title="Radius" intro="Nested corners share a center. The inner radius is the outer radius minus the inset, with a minimum of zero.">
    <Stack>
      <label className="grid gap-1">
        <Text variant="control">Inset · {inset * foundationConfig.spacing.unit}px at default scale</Text>
        <input type="range" aria-label="Inset" className="w-full accent-primary" min="0" max="4" step="0.5"
          value={inset} onChange={e => setInset(e.target.valueAsNumber)} />
      </label>
      <Specimen token="radius.nested" hint="Menu, tab or segmented control"
        measure={(style, el) => style.borderTopLeftRadius + " − " + style.paddingLeft + " → " +
          getComputedStyle(el.firstElementChild!).borderTopLeftRadius}>
        <div className="nested-surface w-full bg-accent ring-1 ring-indicator"
          style={{ "--pds-inset": `calc(var(--spacing) * ${inset})` } as CSSProperties}>
          <div className="nested-corner grid h-12 place-items-center bg-primary text-primary-foreground">
            <Text variant="control">Selected</Text>
          </div>
        </div>
      </Specimen>
    </Stack>
    <Scale name="radiusScale" roles={radiusScale}
      hints={{ inner: "Small details", element: "Button, field or row", container: "Surface, menu or picker",
        page: "Dialog or sheet", pill: "Chip or circular action" }}
      measure={(s, key) => key === "pill" ? "Full" : s.borderTopLeftRadius}
      sample={style => <div className={cn("h-16 w-36 border-2 border-indicator bg-accent", style)} />} />
  </Page>;
}
export const Radius: Story = { render: () => <CornerScale /> };

export const Icon: Story = {
  render: () => <Page title="Icon size" intro="Match the glyph to the surrounding text. Give standalone actions a separate hit area and an accessible name.">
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
  render: () => <Page title="Size" intro="Desktop controls use three heights. On touch devices, compact actions expand to the same minimum as the default button.">
    <Scale name="controlSize" roles={controlSize}
      hints={{ compact: "Dense toolbar", button: "Default field or action",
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
      hints={{ indicator: "Measured progress", panel: "Large drawer movement", feedback: "State or color change", slide: "Change of position", reveal: "Page, menu or dialog entry" }}
      measure={s => Math.round(parseFloat(s.transitionDuration) * 1000) + "ms"}
      sample={(style, key) => <div className={cn(style, "h-9 w-24", radius.pill,
        key === "indicator" && ["origin-left bg-primary transition-transform", !on && "scale-x-50"],
        key === "panel" && ["transition-transform bg-primary", on && "translate-x-10"],
        key === "slide" && ["w-9 bg-primary transition-transform", on && "translate-x-20"],
        key === "feedback" && ["transition-colors", on ? "bg-primary" : "bg-muted-foreground"],
        key === "reveal" && ["bg-primary transition-opacity", !on && "opacity-20"])} />} />
  </Page>;
}
export const Motion: Story = { render: () => <MotionScale /> };

function LayerExample() {
  const [sort, setSort] = useState("Recent");
  return <NavigationGestureProvider>
    <Dialog>
      <DialogTrigger asChild><Button className="self-start" variant="outline">Open dialog with picker</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>Task list</DialogTitle>
        <DialogDescription>The picker opens above this dialog.</DialogDescription>
        <Choice label="Sort by" options={["Recent", "Name", "Status"]} value={sort} change={setSort} />
      </DialogContent>
    </Dialog>
  </NavigationGestureProvider>;
}

export const Elevation: Story = {
  render: () => <Page title="Elevation" intro="Use the lowest elevation that separates a surface from its surroundings. Compare the same surface in both themes.">
    <p className={typeStyle.detail}>Menus and dialogs stack in opening order. Toasts and tooltips stay above this shared layer.</p>
    <LayerExample />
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
      hints={{ focus: "Focus outside a control", inset: "Focus within a clipped row" }}
      measure={s => s.outlineWidth + " · offset " + s.outlineOffset}
      sample={style => <div className={cn(style, radius.row, controlSize.button, "grid w-32 place-items-center bg-accent text-accent-foreground")}>
        <Text variant="control">Tasks</Text>
      </div>} />
  </Page>;
}
export const Interaction: Story = { render: () => <InteractionScale /> };

const searchKey = (name: string) => name.toLowerCase().replace(/[\s-]/g, "");

function OverviewPage() {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const term = searchKey(query);
  const results = term ? pages.flatMap(page => {
    const name = searchKey(page.name);
    const alias = page.aliases.find(value => searchKey(value) === term)
      ?? page.aliases.find(value => searchKey(value).includes(term));
    const titleMatch = name.includes(term);
    if (!titleMatch && !alias && !searchKey(page.section).includes(term) && !searchKey(page.id.split("--")[1]).includes(term)) return [];
    const rank = name === term ? 0 : alias && searchKey(alias) === term ? 1 : titleMatch ? 2 : 3;
    return [{ ...page, rank, alias: titleMatch ? undefined : alias }];
  }).sort((a, b) => a.rank - b.rank) : [];
  return <Preview wide title={<><span className="sm:hidden">PDS</span><span className="hidden sm:inline">Palmagent Design System</span></>}>
    <SearchField inputRef={search} label="Search examples" placeholder="Find a component or example"
      clearLabel="Clear search" value={query} onChange={setQuery} />
    {term ? <section>
      <h2 className="text-sm text-muted-foreground" role="status">{results.length ? `${results.length} result${results.length === 1 ? "" : "s"}` : "No matching examples"}</h2>
      <ul className="divide-y">
        {results.map(page => <li key={page.id}>
          <StoryLink id={page.id} className="flex w-full flex-wrap justify-between gap-x-3 gap-y-1 py-3 text-foreground">
            {page.name}<span className="min-w-0 text-xs font-normal wrap-anywhere text-muted-foreground">{page.alias ?? page.section.replace("/", " · ")}</span>
          </StoryLink>
        </li>)}
      </ul>
    </section> : <>
      <nav aria-label="Foundations" className="flex flex-wrap gap-x-4">
        <StoryLink id="pds-foundations--principles" />
        <StoryLink id="pds-colors--palette" />
        <StoryLink id="pds-foundations--typography" />
        <StoryLink id="pds-foundations--spacing" />
      </nav>
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {guides.map(([label, links]) => <section key={label}>
          <h2 className={typeStyle.heading}>{label}</h2>
          <ul className="mt-2 divide-y">
            {links.map(([id, detail]) => <li key={id}>
              <StoryLink id={id} className="flex min-h-11 w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 py-3">
                <span>{pages.find(page => page.id === id)?.name}</span>
                <span className="text-sm font-normal text-muted-foreground">{detail}</span>
              </StoryLink>
            </li>)}
          </ul>
        </section>)}
      </div>
      <nav aria-label="Review states" className="border-t pt-5">
        <h2 className={typeStyle.heading}>Review states</h2>
        <div className="mt-1 flex flex-wrap gap-x-5">
          {reviews.map(([id, name, args]) => <StoryLink key={id} id={id} args={args}>{name}</StoryLink>)}
        </div>
      </nav>
    </>}
  </Preview>;
}

export const Overview: Story = { render: () => <OverviewPage /> };

function PrinciplesPage() {
  const [name, setName] = useState("Release notes");
  const [draft, setDraft] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  return <Preview title="Design principles" wide>
    <div className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
      <NavigationGestureProvider>
        <SettingsCard divided aria-label="Session preferences">
          <SettingsAction icon={Pencil} detail={name} ref={trigger} aria-haspopup="dialog"
            onClick={() => setDraft(name)}>Session name</SettingsAction>
          <SettingsSwitchRow icon={Bell} id="session-notifications" label="Notifications"
            description="Notify me when the task finishes." defaultChecked />
        </SettingsCard>
        {draft !== undefined && <RenameDialog entity="Session" initialTitle={name} title={draft}
          onChange={setDraft} valid={!!draft.trim() && draft.trim() !== name} returnFocus={trigger}
          onCancel={() => setDraft(undefined)} onSave={() => { setName(draft.trim()); setDraft(undefined); }} />}
      </NavigationGestureProvider>
      <dl className="grid gap-5">
        {[
          ["Hierarchy", "Lead with the label. Keep the current value quieter and explain only the consequence."],
          ["Density", "Group related rows. Let a long name wrap and keep the switch within easy reach."],
          ["Actions", "Apply a switch immediately. Give Save the strongest emphasis only while editing."],
          ["Overlays", "Use a menu for a short choice and a sheet for a draft. Confirm before discarding edits, then return focus."],
        ].map(([title, detail]) => <div key={title}>
          <dt className="font-semibold">{title}</dt>
          <dd className="mt-1 text-sm text-muted-foreground">{detail}</dd>
        </div>)}
      </dl>
    </div>
    <p className="border-t pt-4 text-sm text-muted-foreground">
      PDS Core handles layout, focus and presentation. Product UI supplies the session name,
      decides when Save is available and commits the edit.
    </p>
  </Preview>;
}
export const Principles: Story = { render: () => <PrinciplesPage /> };
