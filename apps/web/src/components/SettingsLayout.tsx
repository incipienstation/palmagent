import { Children, useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button, IconButton } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";
import { Item, itemLayout } from "@/design-system/primitives/Item";
import { Icon, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { controlSize, iconSize, motion, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

export function SettingsPageHeader({ title, titleRef, backLabel, onBack }: {
  title: string; titleRef: Ref<HTMLHeadingElement>; backLabel: string; onBack(): void;
}) {
  return <header className="mx-auto grid w-full max-w-xl shrink-0 grid-cols-[var(--pds-control-height)_minmax(0,1fr)_var(--pds-control-height)] items-center px-3 pt-[var(--safe-top)]">
    <IconButton aria-label={backLabel} onClick={onBack}><ArrowLeft /></IconButton>
    <DialogTitle ref={titleRef} tabIndex={-1} className={cn(typeStyle.title, "py-4 text-center outline-none")}>
      <span className="line-clamp-2 wrap-anywhere">{title}</span>
    </DialogTitle>
  </header>;
}

export function SettingsPanel({ className, ...props }: ComponentProps<"section">) {
  return <Stack asChild gap="section"><section className={className} {...props} /></Stack>;
}

export function SettingsCard({ className, divided, children, ...props }: ComponentProps<typeof FieldGroup> & { divided?: boolean }) {
  return <Surface density="comfortable" asChild>
    <FieldGroup className={cn("gap-0", spacing.inset, className)} {...props}>
      {divided ? Children.map(children, row =>
        <div className="min-w-0 empty:hidden [&:not(:empty)~div]:border-t">{row}</div>) : children}
    </FieldGroup>
  </Surface>;
}

const rowStyles = {
  title: typeStyle.body,
  detail: cn(typeStyle.detail, "min-w-0 text-right text-muted-foreground"),
};

export function SettingsField({ className, orientation = "horizontal", icon, children, ...props }: ComponentProps<typeof Field> & { icon?: LucideIcon }) {
  return <Field orientation={orientation} className={cn(
    rowStyles.title, "px-px",
    orientation === "horizontal" ? cn(itemLayout, "justify-between has-[>[data-slot=field-content]]:items-center") : "gap-2 py-3",
    className,
  )} {...props}>
    {icon && <Icon icon={icon} />}
    {children}
  </Field>;
}

export function SettingsLabel({ className, ...props }: ComponentProps<typeof FieldLabel>) {
  return <FieldLabel className={cn(rowStyles.title, "wrap-anywhere", className)} {...props} />;
}

export function SettingsDetail({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn(rowStyles.detail, "whitespace-normal wrap-anywhere", className)} {...props} />;
}

export function SettingsSwitchRow({ icon, label, id, children, ...props }: {
  icon?: LucideIcon; label: string; id: string;
} & ComponentProps<typeof Switch>) {
  return <Field orientation="horizontal" data-disabled={props.disabled}
    className={cn("relative px-px", radius.row, !props.disabled && "hover:bg-foreground/5")}>
    <Item as="div" inset={false} start={icon && <Icon icon={icon} />}
      label={<SettingsLabel htmlFor={id} className="cursor-pointer after:absolute after:inset-0">{label}</SettingsLabel>}
      description={children}
      end={<Switch id={id} className="relative" {...props} />} />
  </Field>;
}

export function SettingsAction({ icon, children, detail, showChevron = true, className, ...props }: ComponentProps<typeof Button> & {
  icon: LucideIcon; detail?: ReactNode; showChevron?: boolean;
}) {
  return <Button type="button" variant="ghost" size="item"
    className={cn(rowStyles.title, "px-px hover:bg-foreground/5", className)} {...props}>
    <Item inset={false} start={<Icon icon={icon} />} label={children} value={detail}
      end={showChevron && <Icon icon={ChevronRight} size="inline" className="text-muted-foreground group-aria-expanded/button:rotate-90" />} />
  </Button>;
}

export function SettingsHelp({ title, children }: { title: string; children: ReactNode }) {
  return <details className={cn(typeStyle.note, "group text-muted-foreground")}>
    <summary className={cn(controlSize.target, spacing.compact, radius.small,
      "flex cursor-pointer list-none items-center outline-none focus-visible:control-focus [&::-webkit-details-marker]:hidden")}>
      <ChevronRight className={cn(iconSize.inline, motion.slide, "transition-transform group-open:rotate-90")} aria-hidden="true" />
      {title}
    </summary>
    <div className="flex flex-col gap-2 pb-2 pl-6">{children}</div>
  </details>;
}

export function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <Stack asChild>
    <section aria-labelledby={id}>
      <h3 id={id} className={spacing.inset}><Text variant="control" className="font-semibold">{label}</Text></h3>
      {children}
    </section>
  </Stack>;
}

export function SettingsSelectRow({ label, icon, labelContent = label, valueLabel, placeholder, children, ...props }: {
  label: string; icon?: LucideIcon; labelContent?: ReactNode; valueLabel?: ReactNode; placeholder?: ReactNode; children: ReactNode;
} & Pick<ComponentProps<typeof Select>, "value" | "onValueChange" | "disabled">) {
  return <Select {...props}>
    <SelectTrigger aria-label={label} className={cn(rowStyles.title, radius.row,
      "h-auto gap-(--pds-item-gap) border-0 bg-transparent px-px py-0 hover:bg-foreground/5 focus-visible:inset-focus")}>
      <Item inset={false} start={icon && <Icon icon={icon} />} label={labelContent}
        value={<SelectValue placeholder={placeholder}>{valueLabel}</SelectValue>} />
    </SelectTrigger>
    <SelectContent><SelectGroup>{children}</SelectGroup></SelectContent>
  </Select>;
}
