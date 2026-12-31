import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo, useRef, useState } from "react";
import { PaletteExplorer } from "./Palette";
import { ColorCurves } from "./ColorCurves";
import { Switch } from "../components/ui/switch";
import { StatusBadge } from "../components/chips";
import { Alert } from "../components/ui/alert";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { statusTone } from "../lib/status";
import { Flag } from "./Example";
import { Preview } from "./Preview";
import { SearchField } from "@/components/ui/search-field";
import type brand from "../brand.json";
import { colorPairs, contrast, type ColorPair } from "./contrast";

const meta = { title: "PDS/Foundations/Color", id: "pds-colors", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function measure(styles: CSSStyleDeclaration, { ink, fill, minimum }: ColorPair) {
  const color = styles.getPropertyValue("--pds-" + ink).trim();
  const background = styles.getPropertyValue("--pds-" + fill).trim();
  const ratio = contrast(color, background);
  return { color, background, ratio, pass: ratio >= minimum };
}

function roleQuery(query: string) {
  return query.trim().toLowerCase().replace(/^--pds-/, "");
}

function ContrastReview() {
  const [light, setLight] = useState<HTMLDivElement | null>(null);
  const [dark, setDark] = useState<HTMLDivElement | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [failures, showFailures] = useState(false);
  const [all, showAll] = useState(false);
  // Measure the same resolved variables as the product, including brand overrides.
  const rows = useMemo(() => {
    if (!light || !dark) return [];
    const styles = [getComputedStyle(light), getComputedStyle(dark)];
    return colorPairs.map(pair => {
      const checks = styles.map(style => measure(style, pair));
      const margin = Math.min(...checks.map(check => check.ratio)) - pair.minimum;
      return { ...pair, checks, margin };
    }).sort((a, b) => a.margin - b.margin);
  }, [light, dark]);
  const checked = rows.flatMap(row => row.checks);
  const count = checked.filter(check => check.pass).length;
  const needle = roleQuery(query);
  const matches = rows.filter(row => (!failures || row.margin < 0) && (row.ink.includes(needle) || row.fill.includes(needle)));
  const limit = 6;
  return <Preview title="Contrast" wide>
    <div hidden>
      <div className="light" ref={setLight} />
      <div className="dark" ref={setDark} />
    </div>
    <section className="grid gap-1">
      <h2 className="font-semibold tabular-nums">{count} of {checked.length} checks passed</h2>
      <p className="text-sm text-muted-foreground">Both themes use the same targets. The smallest margins appear first.</p>
    </section>
    <SearchField inputRef={search} label="Find a color role" clearLabel="Clear role search" value={query}
      onChange={value => { setQuery(value); showAll(false); }} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status" className="text-sm text-muted-foreground">{matches.length} {matches.length === 1 ? "pair" : "pairs"}</span>
      <Flag label={`Below target (${checked.length - count})`} value={failures} change={value => { showFailures(value); showAll(false); }} />
    </div>
    <div className="divide-y">
      {(all ? matches : matches.slice(0, limit)).map(({ ink, fill, minimum, checks }) =>
        <section key={ink + fill} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[1.4fr_1fr_1fr] sm:items-center">
          <div className="grid min-w-0 grid-cols-[1fr_auto] gap-x-2 text-sm sm:grid-cols-1">
            <h3 className="font-medium wrap-anywhere">{ink}</h3>
            <span className="col-start-1 text-muted-foreground wrap-anywhere">{fill}</span>
            <span className="col-start-2 row-start-1 text-xs text-muted-foreground sm:col-auto sm:row-auto sm:mt-1">Target {minimum}:1</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:contents">
            {checks.map(({ color, background, ratio, pass }, index) =>
              <div key={index} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span aria-hidden className="grid size-9 place-items-center rounded-lg border font-medium"
                  style={{ color, background }}>{minimum === 3 ? "●" : "Aa"}</span>
                <div>
                  <span className="block text-xs text-muted-foreground">{index ? "Dark" : "Light"}</span>
                  <span className="text-sm font-medium tabular-nums">{ratio.toFixed(2)}:1</span>
                </div>
                {!pass && <span className="text-sm font-medium text-destructive">Below target</span>}
                <code className="basis-full text-xs text-muted-foreground wrap-anywhere">{color} / {background}</code>
              </div>)}
          </div>
        </section>)}
      {!matches.length && <p className="py-3 text-sm">{failures && !needle ? "All pairs meet their targets." : "No matching pairs"}</p>}
    </div>
    {matches.length > limit && <Button variant="outline" onClick={() => {
      showAll(!all);
      if (all) search.current?.scrollIntoView({ block: "start" });
    }}>{all ? "Show fewer pairs" : `Show all ${matches.length} pairs`}</Button>}
  </Preview>;
}

function Theme({ mode }: { mode: keyof typeof brand }) {
  return <section className={mode + " min-w-0 rounded-2xl border bg-background p-4 text-foreground"}>
    <h2 className="mb-3 text-lg font-semibold capitalize">{mode}</h2>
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
  </section>;
}

function AppliedColors() {
  return <Preview title="Applied colors" wide>
    <div className="grid gap-3 md:grid-cols-2">
      <Theme mode="light" /><Theme mode="dark" />
    </div>
  </Preview>;
}

export const Palette: Story = { render: () => <PaletteExplorer /> };
export const Curves: Story = { render: () => <ColorCurves /> };
export const Components: Story = { render: () => <AppliedColors /> };
export const Contrast: Story = { render: () => <ContrastReview /> };

function SemanticColors() {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const roles = [...new Set(colorPairs.flatMap(pair => [pair.ink, pair.fill]))].sort()
    .filter(name => name.includes(roleQuery(query)));
  return <Preview title="Semantic colors">
    <p className="text-sm text-muted-foreground">Choose a role by purpose. These are the colors used by the contrast checks, resolved for the selected theme.</p>
    <SearchField compact inputRef={search} label="Find a role" clearLabel="Clear role search" value={query} onChange={setQuery} />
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
