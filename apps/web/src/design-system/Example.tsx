import type { ReactNode } from "react";
import { NavigationGestureProvider } from "../NavigationGestureProvider";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Switch } from "../components/ui/switch";
import { Inline, Stack, Text } from "./primitives/layout";
import { cn } from "../lib/utils";
import { radius, typeStyle } from "./tokens/foundations";
import { Preview } from "./Preview";
import { CopyButton } from "./patterns/TransferActions";

export function Choice<const T extends string>({ label, options, value, change }: {
  label: string; options: readonly T[]; value: T; change(value: NoInfer<T>): void;
}) {
  return <Inline wrap justify="between">
    <Text variant="control">{label}</Text>
    <Select value={value} onValueChange={next => {
      const match = options.find(option => option === next);
      if (match) change(match);
    }}>
      <SelectTrigger aria-label={label} className="w-fit min-w-36 max-w-full"><SelectValue /></SelectTrigger>
      <SelectContent><SelectGroup>{options.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>
  </Inline>;
}

export function Flag({ label, value, change }: { label: string; value: boolean; change(value: boolean): void }) {
  return <Inline asChild justify="between">
    <label><Text variant="control">{label}</Text><Switch checked={value} onCheckedChange={change} /></label>
  </Inline>;
}

export function Reference({ code, properties }: { code: string; properties: Record<string, string> }) {
  return <section className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 [&>p]:col-span-full">
    <h2 className="text-sm font-semibold">Usage</h2>
    <CopyButton label="Copy code" size="icon-lg" value={code} />
    <pre className={cn(radius.surface, typeStyle.code, "col-span-full bg-card p-4 whitespace-pre-wrap wrap-anywhere select-text")}><code>{code}</code></pre>
    <h2 className="col-span-full mt-2 text-sm font-semibold">Props</h2>
    <dl className="col-span-full divide-y text-sm">
      {Object.entries(properties).map(([name, description]) => <div key={name}
        className="grid gap-1 py-2 wrap-anywhere sm:grid-cols-[10rem_1fr]">
        <dt className="font-mono">{name}</dt>
        <dd className="text-muted-foreground">{description}</dd>
      </div>)}
    </dl>
  </section>;
}

export function Example({ title, usage, children, controls, code, properties, unframed }: {
  title: string; usage: ReactNode; children: ReactNode; controls?: ReactNode; unframed?: boolean;
  code: string; properties: Record<string, string>;
}) {
  return <Preview title={title} wide={unframed}>
    <p className="text-sm leading-relaxed text-muted-foreground">{usage}</p>
    <NavigationGestureProvider>
      <section aria-label="Example" className={cn("grid min-w-0 grid-cols-1 gap-3", unframed ? "-mx-4" : "rounded-2xl border p-4")}>
        {children}
      </section>
      {controls && <Stack gap="row" asChild><section aria-label="Controls">{controls}</section></Stack>}
    </NavigationGestureProvider>
    <Reference code={code} properties={properties} />
  </Preview>;
}
