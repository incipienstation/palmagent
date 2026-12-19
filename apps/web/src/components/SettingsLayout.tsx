import { BackButton } from "@/design-system/patterns/BackButton";
import { CenteredHeader } from "@/design-system/patterns/Page";
import { preferenceRow } from "@/design-system/controls";
import { Children, useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";
import { Item, itemLayout } from "@/design-system/primitives/Item";
import { Icon, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { controlSize, iconSize, motion, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

export function SettingsPageHeader({ title, titleRef, backLabel, onBack }: {
  title: string; titleRef: Ref<HTMLHeadingElement>; backLabel: string; onBack(): void;
}) {
  return <CenteredHeader className="max-w-(--pds-page-detail)" leading={<BackButton aria-label={backLabel} onClick={onBack} />}>
    <DialogTitle ref={titleRef} tabIndex={-1} className="min-w-0 max-w-full py-1 text-center outline-none">
      <Text variant="heading" lines={2}>{title}</Text>
    </DialogTitle>
  </CenteredHeader>;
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
  title: typeStyle.reading,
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

export function SettingsSwitchRow({ icon, label, id, description, error, className, ...props }: {
  icon?: LucideIcon; label: string; id: string; description?: ReactNode; error?: ReactNode;
} & Omit<ComponentProps<typeof Switch>, "children" | "aria-describedby">) {
  const hint = description ? id + "-description" : undefined;
  const failure = error ? id + "-error" : undefined;
  return <Field orientation="horizontal" data-disabled={props.disabled} className={preferenceRow}>
    <Item as="div" inset={false} start={icon && <Icon icon={icon} />}
      label={<SettingsLabel htmlFor={id} className="cursor-pointer after:absolute after:inset-0">{label}</SettingsLabel>}
      description={description && <FieldDescription id={hint}>{description}</FieldDescription>}
      status={error && <FieldError id={failure}>{error}</FieldError>}
      end={<Switch id={id} className={cn("any-pointer-coarse:-my-(--pds-item-padding)", className)}
        aria-describedby={[hint, failure].filter(Boolean).join(" ") || undefined} {...props} />} />
  </Field>;
}

export function SettingsAction({ icon, children, detail, showChevron = true, className, ...props }: ComponentProps<typeof Button> & {
  icon: LucideIcon; detail?: ReactNode; showChevron?: boolean;
}) {
  return <Button type="button" variant="ghost" size="item"
    className={cn(preferenceRow, className)} {...props}>
    <Item inset={false} start={<Icon icon={icon} />} label={children} value={detail}
      end={showChevron && <Icon icon={ChevronRight} size="inline" tone="muted" className="group-aria-expanded/button:rotate-90" />} />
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
      <Text asChild variant="control" weight="semibold" className={spacing.inset}><h3 id={id}>{label}</h3></Text>
      {children}
    </section>
  </Stack>;
}

export function SettingsSelectRow({ label, icon, labelContent = label, valueLabel, placeholder, children, align, ...props }: {
  label: string; icon?: LucideIcon; labelContent?: ReactNode; valueLabel?: ReactNode; placeholder?: ReactNode; children: ReactNode;
  align?: ComponentProps<typeof SelectContent>["align"];
} & Pick<ComponentProps<typeof Select>, "value" | "onValueChange" | "disabled">) {
  const id = useId();
  return <Select {...props}>
    <Field orientation="horizontal" data-disabled={props.disabled} className={preferenceRow}>
      <Item as="div" inset={false} start={icon && <Icon icon={icon} />}
        label={<SettingsLabel htmlFor={id}>{labelContent}</SettingsLabel>}
        value={<SelectTrigger variant="row" id={id} aria-label={label}>
          <Text variant="detail" className="min-w-0"><SelectValue placeholder={placeholder}>{valueLabel}</SelectValue></Text>
        </SelectTrigger>}
        end={<Icon icon={ChevronDown} size="inline" tone="muted" className="pointer-events-none" />} />
    </Field>
    <SelectContent align={align}><SelectGroup>{children}</SelectGroup></SelectContent>
  </Select>;
}
