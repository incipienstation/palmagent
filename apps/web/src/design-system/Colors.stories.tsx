import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState, type CSSProperties } from "react";
import { PaletteExplorer } from "./Palette";
import { ColorCurves } from "./ColorCurves";
import { Switch } from "../components/ui/switch";
import { StatusBadge } from "../components/chips";
import { Alert } from "../components/ui/alert";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { statusTone } from "../lib/status";
import { Preview } from "./Preview";
import { SearchField } from "../components/SearchField";
import brand from "../brand.json";
import { colorPairs, contrast, type ColorPair } from "./contrast";

const meta = { title: "PDS/Foundations/Color", id: "pds-colors", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function Pair({ ink, fill, minimum, styles }: ColorPair & { styles: CSSStyleDeclaration }) {
  const value = (role: string) => styles.getPropertyValue("--pds-" + role).trim();
  const fg = value(ink), bg = value(fill);
  const ratio = contrast(fg, bg);
  return <div className="flex flex-wrap items-center gap-3 border-b py-2 text-sm">
    <span style={{ color: fg, background: bg }} className="rounded-xl px-3 py-2 font-medium">{minimum === 3 ? "●" : "Aa"}</span>
    <div className="flex-1">
      <div>{ink} · {fill}</div>
      <code className="text-xs text-muted-foreground">{fg} / {bg}</code>
    </div>
    <span className="tabular-nums">{ratio < minimum && "Below target · "}{ratio.toFixed(2)}:1 / {minimum}:1</span>
  </div>;
}

function Theme({ mode, pairs }: { mode: keyof typeof brand; pairs: boolean }) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const style = Object.fromEntries(Object.entries(brand[mode]).map(([key, value]) => ["--brand-" + key, value])) as CSSProperties;
  const styles = root && getComputedStyle(root);
  return <section ref={setRoot} style={style} className={mode + " min-w-0 bg-background p-4 text-foreground"}>
    <h2 className="mb-3 text-lg font-semibold capitalize">{mode}</h2>
    {pairs ? styles && colorPairs.map(pair => <Pair key={pair.ink + pair.fill} {...pair} styles={styles} />) : <>
      <div className="flex flex-wrap gap-2 rounded-2xl bg-card p-3">
        <Button>Save</Button><Button variant="destructive">Sign out</Button>
        <Button variant="selected">Selected</Button><Button disabled>Disabled</Button>
      </div>
      <p className="my-3 text-sm text-muted-foreground">Hover, focus or press a button to inspect the state.</p>
      <div className="mb-3 flex flex-wrap gap-3">
        {(Object.keys(statusTone) as Array<keyof typeof statusTone>).map(status => <StatusBadge key={status} status={status} />)}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Switch aria-label="Notifications" />
        <Switch aria-label="Reminders" defaultChecked />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Badge variant="attention">Needs approval</Badge><Badge variant="input">Needs input</Badge>
      </div>
      <div className="grid gap-2">
        <Alert variant="info">Task details are available.</Alert>
        <Alert variant="warning">Reconnecting…</Alert>
        <Alert variant="destructive">Could not load terminals.</Alert>
      </div>
    </>}
  </section>;
}

function Catalog({ pairs = false }) {
  return <div className="grid md:grid-cols-2">
    <Theme mode="light" pairs={pairs} /><Theme mode="dark" pairs={pairs} />
  </div>;
}
export const Palette: Story = { render: () => <PaletteExplorer /> };
export const Curves: Story = { render: () => <ColorCurves /> };
export const Components: Story = { name: "Applied colors", render: () => <Catalog /> };
export const Contrast: Story = { render: () => <Catalog pairs /> };

function SemanticColors() {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const roles = [...new Set(colorPairs.flatMap(pair => [pair.ink, pair.fill]))].sort()
    .filter(name => name.includes(query.trim().toLowerCase()));
  return <Preview title="Semantic colors">
    <p className="text-sm text-muted-foreground">Choose a role by purpose. These are the colors used by the contrast checks, resolved for the selected theme.</p>
    <SearchField compact inputRef={search} label="Find a role" placeholder="Find a role" clearLabel="Clear role search" value={query} onChange={setQuery} />
    <section className="divide-y">
      {roles.map(role => <div key={role} className="flex items-center gap-3 py-2">
        <span className="size-9 shrink-0 rounded-xl border" style={{ background: "var(--pds-" + role + ")" }} />
        <code className="min-w-0 flex-1 text-xs wrap-anywhere">--pds-{role}</code>
      </div>)}
      {!roles.length && <p role="status">No matching roles</p>}
    </section>
  </Preview>;
}

export const Semantic: Story = { render: () => <SemanticColors /> };
