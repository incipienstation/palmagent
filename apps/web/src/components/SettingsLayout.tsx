import { Children, useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button, IconButton } from "@/components/ui/button";
import { Field, FieldContent, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";
import { controlSize, iconSize, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

export function SettingsPageHeader({ title, titleRef, backLabel, onBack }: {
  title: string; titleRef: Ref<HTMLHeadingElement>; backLabel: string; onBack(): void;
}) {
  return <header className="mx-auto grid w-full max-w-xl shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center px-3 pt-[var(--safe-top)]">
    <IconButton aria-label={backLabel} onClick={onBack}><ArrowLeft /></IconButton>
    <DialogTitle ref={titleRef} tabIndex={-1} className={cn(typeStyle.title, "py-4 text-center outline-none")}>
      <span className="line-clamp-2 wrap-anywhere">{title}</span>
    </DialogTitle>
  </header>;
}

export function SettingsPanel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("flex min-w-0 flex-col", spacing.section, className)} {...props} />;
}

export function SettingsCard({ className, divided, children, ...props }: ComponentProps<typeof FieldGroup> & { divided?: boolean }) {
  return <FieldGroup className={cn("gap-0 bg-card", radius.surface, spacing.inset, className)} {...props}>
    {divided ? Children.map(children, row =>
      <div className="min-w-0 empty:hidden [&:not(:empty)~div]:border-t">{row}</div>) : children}
  </FieldGroup>;
}

const rowStyles = {
  layout: cn(controlSize.row, spacing.row),
  icon: cn(iconSize.row, "shrink-0"),
  title: typeStyle.body,
  detail: cn(typeStyle.detail, "min-w-0 text-right text-muted-foreground"),
};

export function SettingsField({ className, orientation = "horizontal", icon: Icon, children, ...props }: ComponentProps<typeof Field> & { icon?: LucideIcon }) {
  return <Field orientation={orientation} className={cn(
    rowStyles.title, "px-px",
    orientation === "horizontal" ? cn(rowStyles.layout, "justify-between py-1.5 has-[>[data-slot=field-content]]:items-center") : "gap-2 py-3",
    className,
  )} {...props}>
    {Icon && <Icon className={rowStyles.icon} aria-hidden="true" />}
    {children}
  </Field>;
}

export function SettingsLabel({ className, ...props }: ComponentProps<typeof FieldLabel>) {
  return <FieldLabel className={cn(rowStyles.title, "wrap-anywhere", className)} {...props} />;
}

export function SettingsDetail({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn(rowStyles.detail, "whitespace-normal wrap-anywhere", className)} {...props} />;
}

export function SettingsSwitchRow({ icon: Icon, label, id, children, ...props }: {
  icon?: LucideIcon; label: string; id: string;
} & ComponentProps<typeof Switch>) {
  return <SettingsField icon={Icon} data-disabled={props.disabled}>
    <FieldContent className={spacing.related}>
      <SettingsLabel htmlFor={id}>{label}</SettingsLabel>
      {children}
    </FieldContent>
    <Switch id={id} {...props} />
  </SettingsField>;
}

export function SettingsAction({ icon: Icon, children, detail, showChevron = true, className, ...props }: ComponentProps<typeof Button> & {
  icon: LucideIcon; detail?: ReactNode; showChevron?: boolean;
}) {
  return <Button type="button" variant="ghost" size="navigation" className={cn(rowStyles.layout, rowStyles.title, "h-auto px-0 py-2", className)} {...props}>
    <Icon className={rowStyles.icon} /><span className="min-w-0 flex-1 text-left whitespace-normal wrap-anywhere">{children}</span>
    {detail && <SettingsDetail className="max-w-[48%]">{detail}</SettingsDetail>}
    {showChevron && <ChevronRight aria-hidden className={cn(iconSize.inline, "text-muted-foreground group-aria-expanded/button:rotate-90")} />}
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
    <h3 id={id} className={cn(spacing.inset, typeStyle.control, "text-muted-foreground")}>{label}</h3>
    {children}
  </section>;
}

export function SettingsSelectRow({ label, icon: Icon, labelContent = label, valueLabel, placeholder, children, ...props }: {
  label: string; icon?: LucideIcon; labelContent?: ReactNode; valueLabel?: ReactNode; placeholder?: ReactNode; children: ReactNode;
} & Pick<ComponentProps<typeof Select>, "value" | "onValueChange" | "disabled">) {
  return <Select {...props}>
    <SelectTrigger aria-label={label} className={cn(rowStyles.layout, rowStyles.title, radius.row,
      "h-auto bg-transparent px-0 [&>span]:overflow-visible [&>span]:whitespace-normal")}>
      {Icon && <Icon className={rowStyles.icon} aria-hidden />}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 wrap-anywhere">
        <span className="min-w-0 text-left">{labelContent}</span>
        <span className={cn(rowStyles.detail, "ml-auto")}><SelectValue placeholder={placeholder}>{valueLabel}</SelectValue></span>
      </span>
    </SelectTrigger>
    <SelectContent><SelectGroup>{children}</SelectGroup></SelectContent>
  </Select>;
}
