import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { Related, usePreview } from "./Preview";
import brand from "../brand.json";
import { contrast } from "./contrast";
import { palettes, tones } from "@/shared/ui/tokens/palette";
import "./palette.css";

const primary = palettes.light.flat().find(s => s.hex === brand.light.primary)!;
const themes = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
] as const;

export function PaletteExplorer() {
  const { dark, setDark } = usePreview();
  const mode = dark ? "dark" : "light";
  const [selected, select] = useState(primary.name);
  const palette = palettes[mode];
  const current = palette.flat().find(s => s.name === selected)!;
  const ink = contrast(current.hex, "#ffffff") >= 4.5 ? "#ffffff" : "#000000";

  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, column: number) {
    const grid = event.currentTarget.parentElement!;
    const transposed = getComputedStyle(grid).getPropertyValue("--vertical").trim() === "1";
    const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!dx && !dy) return;
    event.preventDefault();
    const next = palette[row + (transposed ? dx : dy)]?.[column + (transposed ? dy : dx)];
    if (next) {
      select(next.name);
      grid.querySelector<HTMLButtonElement>(`button[aria-label="${next.name}"]`)?.focus();
    }
  }

  return <main className={mode + " palette-page"}>
    <header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Color palette</h1>
        <div role="group" aria-label="Palette theme" className="flex rounded-full bg-card p-1">
          {themes.map(({ mode: value, label, Icon }) =>
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => setDark(value === "dark")}
              className="flex h-10 items-center gap-1.5 rounded-full px-2.5 sm:px-3 text-sm text-muted-foreground aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-sm">
              <Icon aria-hidden size={16} />{label}
            </button>)}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">11 steps per family, from subtle to strong.</p>
    </header>
    <div className="palette-inspector" aria-live="polite">
      <div className="palette-sample" style={{ backgroundColor: current.hex, color: ink }}>Aa</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <code className="select-all text-sm font-semibold">{current.name}</code>
          {current.anchor && <span className="text-xs text-muted-foreground">Brand</span>}
        </div>
        <div className="flex flex-wrap gap-x-4 text-xs leading-5 text-muted-foreground">
          <code className="select-all uppercase">{current.hex}</code>
          <code className="select-all">oklch({current.lightness.toFixed(1)}% {current.chroma.toFixed(3)} {current.hue?.toFixed(1) ?? "none"})</code>
        </div>
      </div>
    </div>
    <div className="palette-grid" role="group" aria-label="Color swatches"
      style={{ "--steps": tones.length, "--families": palette.length } as CSSProperties}>
      {tones.map((tone, i) => <span key={tone} className="palette-tone" style={{ "--step": i + 2 } as CSSProperties}>{tone}</span>)}
      {palette.map(([{ family }], i) =>
        <span key={family} className="palette-family" style={{ "--family": i + 2 } as CSSProperties}>{family}</span>)}
      {palette.map((row, i) => row.map((s, j) =>
        <button key={s.name} type="button" aria-label={s.name} title={s.name + " · " + s.hex}
          aria-pressed={s === current} tabIndex={s === current ? 0 : -1}
          style={{ "--step": j + 2, "--family": i + 2, background: `var(${s.name})` } as CSSProperties}
          onClick={() => select(s.name)} onKeyDown={event => navigate(event, i, j)}>
          {s === current && <Check aria-hidden size={17} strokeWidth={3} color={ink} />}
        </button>))}
    </div>
    <p className="mt-5 text-sm text-muted-foreground">Switch themes to compare the same step. The inspector shows the measured OKLCH value of each sRGB color.</p>
    <Related />
  </main>;
}
