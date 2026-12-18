import { useLayoutEffect, useState, type ReactNode } from "react";
import brand from "../brand.json";
import { Switch } from "../components/ui/switch";
import { cn } from "../lib/utils";
import { spacing, typeStyle } from "./tokens/foundations";

export function Preview({ title, children, wide, screen, dark: controlled }: { title: string; children: ReactNode; wide?: boolean; screen?: boolean; dark?: boolean }) {
  const [mode, setDark] = useState(false);
  const dark = controlled ?? mode;
  // Include portalled menus in the preview and restore the iframe on story changes.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    return () => { root.classList.toggle("dark", previous); };
  }, [dark]);
  const tokens = Object.entries(brand[dark ? "dark" : "light"])
    .map(([key, value]) => `--brand-${key}: ${value}`).join(";");
  return <main className={cn("mx-auto flex flex-col px-4 py-5 text-foreground", screen ? "max-w-[90rem]" : wide ? "max-w-4xl" : "max-w-xl", spacing.section)}>
    <style>{`:root { ${tokens} }`}</style>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className={wide ? typeStyle.page : typeStyle.title}>{title}</h1>
      {controlled === undefined && <label className={cn("flex items-center", spacing.compact, typeStyle.control)}>
        Dark mode <Switch checked={dark} onCheckedChange={setDark} />
      </label>}
    </header>
    {children}
  </main>;
}
