import { useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button, IconButton } from "@/components/ui/button";
import { Field, FieldContent, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";
import { cn } from "@/lib/utils";

export function SettingsPageHeader({ title, titleRef, backLabel, onBack }: {
  title: string; titleRef: Ref<HTMLHeadingElement>; backLabel: string; onBack(): void;
}) {
  return <header className="mx-auto grid w-full max-w-xl shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center px-3 pt-[var(--safe-top)]">
    <IconButton aria-label={backLabel} onClick={onBack}><ArrowLeft /></IconButton>
    <DialogTitle ref={titleRef} tabIndex={-1} className="truncate py-4 text-center text-lg font-semibold outline-none">{title}</DialogTitle>
  </header>;
}

export function SettingsPanel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("flex min-w-0 flex-col gap-4", className)} {...props} />;
}

export function SettingsCard({ className, ...props }: ComponentProps<typeof FieldGroup>) {
  return <FieldGroup className={cn("gap-0 rounded-2xl bg-card px-3", className)} {...props} />;
}

export function SettingsField({ className, orientation = "horizontal", ...props }: ComponentProps<typeof Field>) {
  return <Field orientation={orientation} className={cn(
    orientation === "horizontal" ? "min-h-12 justify-between py-1.5 has-[>[data-slot=field-content]]:items-center" : "gap-2 py-3",
    className,
  )} {...props} />;
}

export function SettingsSwitchRow({ icon: Icon, label, id, children, ...props }: {
  icon: LucideIcon; label: string; id: string;
} & ComponentProps<typeof Switch>) {
  return <SettingsField className="px-px">
    <Icon className="size-5 shrink-0" aria-hidden="true" />
    <FieldContent>
      <FieldLabel htmlFor={id} variant="setting" className="text-base font-normal">{label}</FieldLabel>
      {children}
    </FieldContent>
    <Switch id={id} {...props} />
  </SettingsField>;
}

export function SettingsAction({ icon: Icon, children, detail, ...props }: ComponentProps<typeof Button> & {
  icon: LucideIcon; detail?: ReactNode;
}) {
  return <Button type="button" variant="ghost" size="navigation" className="h-auto min-h-12 gap-3 px-0 py-2 font-normal" {...props}>
    <Icon data-icon="inline-start" /><span className="min-w-0 flex-1 text-left whitespace-normal wrap-anywhere">{children}</span>
    {detail && <span className="max-w-[48%] text-right text-sm whitespace-normal wrap-anywhere text-muted-foreground">{detail}</span>}
    <ChevronRight className="text-muted-foreground group-aria-expanded/button:rotate-90" />
  </Button>;
}

export function SettingsHelp({ title, children }: { title: string; children: ReactNode }) {
  return <details className="group text-xs text-muted-foreground">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
      {title}
    </summary>
    <div className="flex flex-col gap-2 pb-2 pl-6">{children}</div>
  </details>;
}

export function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="flex flex-col gap-1.5">
    <h3 id={id} className="px-3 text-sm font-medium text-muted-foreground">{label}</h3>
    {children}
  </section>;
}

export function SettingsSelectRow({ label, icon: Icon, labelContent = label, placeholder, children, ...props }: {
  label: string; icon: LucideIcon; labelContent?: ReactNode; placeholder?: ReactNode; children: ReactNode;
} & Pick<ComponentProps<typeof Select>, "value" | "onValueChange" | "disabled">) {
  return <Select {...props}>
    <SelectTrigger aria-label={label} className="h-12 gap-3 rounded-xl bg-transparent px-0 text-base">
      <Icon className="size-5 shrink-0" /><span className="shrink-0 text-left">{labelContent}</span>
      <span className="ml-auto min-w-0 text-right text-sm text-muted-foreground"><SelectValue placeholder={placeholder} /></span>
    </SelectTrigger>
    <SelectContent><SelectGroup>{children}</SelectGroup></SelectContent>
  </Select>;
}
