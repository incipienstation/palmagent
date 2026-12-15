import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, Moon, Sun } from "lucide-react";
import brand from "../brand.json";
import { contrast } from "./contrast";
import { palette, tones } from "./tokens/palette";
import "./palette.css";

const primary = palette.flat().find(s => s.hex === brand.light.primary)!;

export function PaletteExplorer() {
  const [current, select] = useState(primary);
  const [dark, setDark] = useState(false);
  const mode = dark ? "dark" : "light";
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
      select(next);
      grid.querySelector<HTMLButtonElement>(`button[aria-label="${next.name}"]`)?.focus();
    }
  }

  return <main className={mode + " palette-page"} style={{ "--brand-chrome": brand[mode].chrome } as CSSProperties}>
    <header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Color palette</h1>
        <button type="button" className="flex h-11 items-center gap-2 rounded-full bg-card px-4 text-sm"
          aria-pressed={dark} aria-label="Dark background" onClick={() => setDark(!dark)}>
          {dark ? <Moon size={16} /> : <Sun size={16} />}
          {dark ? "Dark" : "Light"}
        </button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Select a swatch to inspect its sRGB value and measured OKLCH coordinates.</p>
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
          onClick={() => select(s)} onKeyDown={event => navigate(event, i, j)}>
          {s === current && <Check aria-hidden size={17} strokeWidth={3} color={ink} />}
        </button>))}
    </div>
    <p className="mt-5 text-sm text-muted-foreground">Numbers mark target lightness. Amber is adjusted for legibility, and Palm Teal keeps the product’s brand colors.</p>
  </main>;
}
