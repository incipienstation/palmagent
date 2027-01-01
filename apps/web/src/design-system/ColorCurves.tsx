import { useState, type KeyboardEvent } from "react";
import { ThemeSwitch, Related, usePreview } from "./Preview";
import brand from "../brand.json";
import { contrast } from "./contrast";
import { palettes, tones } from "@/shared/ui/tokens/palette";
import "./curves.css";

const modes = ["light", "dark"] as const;
const families = palettes.light.map(row => row[0].family);
const last = tones.length - 1;
const metrics = {
  ratio: { title: "Canvas contrast", ticks: [1, 2, 4, 8, 16, 21], unit: ":1" },
  lightness: { title: "OKLCH lightness", ticks: [0, 25, 50, 75, 100], unit: "%" },
};

function series(family: number) {
  return modes.map(mode => ({
    mode,
    steps: palettes[mode][family].map(s => ({ ...s, ratio: contrast(s.hex, brand[mode].chrome) })),
  }));
}

function Chart({ metric, data, index, select }: {
  metric: keyof typeof metrics;
  data: ReturnType<typeof series>;
  index: number;
  select: (index: number) => void;
}) {
  const { title, ticks, unit } = metrics[metric];
  // A logarithmic ratio axis keeps the subtle fills near 1:1 distinguishable.
  const y = (value: number) => metric === "ratio"
    ? 100 * (1 - Math.log(value) / Math.log(21))
    : 100 - value;
  const format = (value: number) => value.toFixed(metric === "ratio" ? 2 : 1) + unit;

  function navigate(event: KeyboardEvent<HTMLButtonElement>, position: number) {
    const next = { ArrowLeft: position - 1, ArrowRight: position + 1, Home: 0, End: last }[event.key];
    if (next === undefined || next < 0 || next > last) return;
    event.preventDefault();
    select(next);
    event.currentTarget.parentElement!.querySelectorAll("button")[next].focus();
  }

  return <section className="curve-chart">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2>{title}</h2>
      <span className="text-xs capitalize text-muted-foreground">{data[0].steps[index].family} {tones[index]}</span>
    </div>
    <div className="curve-values">
      {data.map(({ mode, steps }) => <span key={mode} className={`series-${mode}`}>
        {mode} <strong>{format(steps[index][metric])}</strong>
      </span>)}
    </div>
    <div className="curve-plot" role="group" aria-label={title}>
      {ticks.map(tick => <div key={tick} aria-hidden className="curve-rule" style={{ top: y(tick) + "%" }}>
        <span>{tick}{unit}</span>
      </div>)}
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
        {data.map(({ mode, steps }) =>
          <polyline key={mode} className={`series-${mode}`} vectorEffect="non-scaling-stroke"
            points={steps.map((step, i) => `${i * 100 / last},${y(step[metric])}`).join(" ")} />)}
      </svg>
      {tones.map((tone, i) => <button key={tone} type="button" aria-pressed={index === i}
        aria-label={`${tone}, ${data.map(({ mode, steps }) => mode + " " + format(steps[i][metric])).join(", ")}`}
        tabIndex={index === i ? 0 : -1} style={{ left: i * 100 / last + "%" }}
        onClick={() => select(i)} onKeyDown={event => navigate(event, i)}>
        {data.map(({ mode, steps }) =>
          <i key={mode} className={`series-${mode}`} style={{ top: y(steps[i][metric]) + "%" }} />)}
        <span>{tone}</span>
      </button>)}
    </div>
  </section>;
}

export function ColorCurves() {
  const [family, setFamily] = useState(families.indexOf("teal"));
  const [index, select] = useState(tones.indexOf(500));
  const data = series(family);
  const { dark } = usePreview();
  const mode = dark ? "dark" : "light";

  return <main className={mode + " curve-page"}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">Color curves</h1>
      <ThemeSwitch />
    </header>
    <div className="curve-families" role="group" aria-label="Color family">
      {families.map((name, i) => <button key={name} type="button" aria-pressed={i === family} onClick={() => setFamily(i)}>
        <i style={{ background: palettes.light[i][tones.indexOf(500)].hex }} />{name}
      </button>)}
    </div>
    <div className="curve-pair" aria-live="polite">
      {data.map(({ mode, steps }) => {
        const step = steps[index];
        return <div key={mode} style={{ background: brand[mode].chrome, color: brand[mode === "light" ? "dark" : "light"].chrome }}>
          <i style={{ background: step.hex }} />
          <div>
            <strong className="capitalize">{step.family} {step.tone}</strong>
            <code>{step.hex.toUpperCase()}</code>
            <span className="capitalize">{mode} · {brand[mode].chrome.toUpperCase()}</span>
          </div>
        </div>;
      })}
    </div>
    <div className="curve-charts">
      <Chart metric="ratio" data={data} index={index} select={select} />
      <Chart metric="lightness" data={data} index={index} select={select} />
    </div>
    <p className="mt-4 text-sm text-muted-foreground">
      Ratios compare each swatch with its theme’s canvas on a logarithmic scale.
      OKLCH lightness is measured after conversion to sRGB.
    </p>
    <Related />
  </main>;
}
