import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { guides, pages, type StoryId } from "./catalog";
import { Switch } from "@/shared/ui/switch";
import { cn } from "@/shared/lib/utils";
import { spacing, typeStyle } from "@/shared/ui/tokens/foundations";

export const PreviewContext = createContext<{
  id: string;
  dark: boolean;
  setDark(value: boolean): void;
  args: Record<string, unknown>;
  update(changes: Record<string, unknown>): void;
} | null>(null);

export function usePreview() {
  const preview = useContext(PreviewContext);
  if (!preview) throw new Error("Missing Storybook preview");
  return preview;
}

// Resolve only the options the example can actually render, including for shared URLs.
export function useChoice<T extends string>(name: string, options: readonly T[]): [T, (value: T) => void] {
  const { args, update } = usePreview();
  return [options.find(value => value === args[name]) ?? options[0], value => update({ [name]: value })];
}

export function useFlag(name: string): [boolean, (value: boolean) => void] {
  const { args, update } = usePreview();
  return [args[name] === true, value => update({ [name]: value })];
}

export function ThemeSwitch() {
  const { dark, setDark } = usePreview();
  return <label className={cn("flex items-center", spacing.compact, typeStyle.control)}>
    Dark mode <Switch checked={dark} onCheckedChange={setDark} />
  </label>;
}

export function StoryLink({ id, args, children, className }: {
  id: StoryId; args?: string; children?: ReactNode; className?: string;
}) {
  const { dark } = usePreview();
  const path = window.self === window.top ? `./iframe.html?viewMode=story&id=${id}` : `./?path=/story/${id}`;
  const href = path + (args ? "&args=" + args : "") + (dark ? "&globals=theme:dark" : "");
  return <a href={href} target="_top"
    className={cn("inline-flex min-h-10 items-center rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring", className)}>
    {children ?? pages.find(page => page.id === id)?.name}
  </a>;
}

export function Related() {
  const { id } = usePreview();
  if (id === "pds-foundations--overview") return null;
  const current = pages.find(page => page.id === id);
  const guide = guides.find(([, links]) => links.some(([target]) => target === id));
  const siblings = pages.filter(page => page.section === current?.section && page.id !== "pds-foundations--overview");
  const index = siblings.findIndex(page => page.id === id);
  const links = new Set<StoryId>(guide?.[1].map(([target]) => target).filter(target => target !== id));
  for (const neighbor of [siblings[index + 1], siblings[index - 1]]) {
    if (neighbor && links.size < 3) links.add(neighbor.id);
  }
  return <nav aria-label="Related examples" className="flex flex-wrap items-center gap-x-5 border-t pt-3">
    <StoryLink id="pds-foundations--overview" className="text-muted-foreground">All examples</StoryLink>
    {[...links].map(target => <StoryLink key={target} id={target} />)}
  </nav>;
}

export function Preview({ title, children, wide, screen, settings }: {
  title: ReactNode; children: ReactNode; wide?: boolean; screen?: boolean; settings?: boolean;
}) {
  const { dark } = usePreview();
  // Include portalled menus and restore the iframe on story changes.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    return () => { root.classList.toggle("dark", previous); };
  }, [dark]);
  return <main className={cn("mx-auto flex flex-col px-4 py-5 text-foreground",
    screen ? "max-w-[90rem]" : wide ? "max-w-4xl" : "max-w-xl", spacing.section)}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className={wide ? typeStyle.page : typeStyle.title}>{title}</h1>
      {!settings && <ThemeSwitch />}
    </header>
    {children}
    <Related />
  </main>;
}
