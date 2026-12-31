import { Disclosure, DisclosureContent, DisclosureTrigger, type DisclosureState } from "@/design-system/patterns/Disclosure";
import { BackButton } from "@/design-system/patterns/BackButton";
import { CenteredHeader } from "@/design-system/patterns/Page";
import { Children, useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";
import { Item, itemLayout } from "@/design-system/primitives/Item";
import { Icon, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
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

// Keep the rule on the row boundary so it never follows a button's rounded corners.
export function SettingsRow(props: Pick<ComponentProps<"div">, "children" | "hidden">) {
  return <div className="min-w-0 empty:hidden [&:not([hidden]):not(:empty)~div]:border-t" {...props} />;
}

export function SettingsCard({ className, divided, children, ...props }: ComponentProps<typeof FieldGroup> & { divided?: boolean }) {
  return <Surface density="comfortable" asChild>
    <FieldGroup className={cn("gap-0 rounded-(--pds-radius-large)", spacing.inset, className)} {...props}>
      {divided ? Children.map(children, row => <SettingsRow>{row}</SettingsRow>) : children}
    </FieldGroup>
  </Surface>;
}

const preferenceRow = cn(typeStyle.reading, radius.row,
  "relative min-w-0 px-px hover:bg-foreground/5 data-[disabled=true]:hover:bg-transparent");

export function SettingsField({ className, icon, children, ...props }: Omit<ComponentProps<typeof Field>, "orientation"> & { icon?: LucideIcon }) {
  return <Field orientation="horizontal" className={cn(typeStyle.reading, itemLayout,
    "justify-between px-px has-[>[data-slot=field-content]]:items-center", className)} {...props}>
    {icon && <Icon icon={icon} tone="muted" />}
    {children}
  </Field>;
}

export function SettingsLabel({ className, ...props }: ComponentProps<typeof FieldLabel>) {
  return <FieldLabel className={cn(typeStyle.reading, "wrap-anywhere", className)} {...props} />;
}

export function SettingsDetail({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn(typeStyle.detail, "min-w-0 text-right whitespace-normal text-muted-foreground wrap-anywhere", className)} {...props} />;
}

export function SettingsSwitchRow({ icon, label, id, description, error, className, ...props }: {
  icon?: LucideIcon; label: string; id: string; description?: ReactNode; error?: ReactNode;
} & Omit<ComponentProps<typeof Switch>, "children" | "aria-describedby">) {
  const hint = description ? id + "-description" : undefined;
  const failure = error ? id + "-error" : undefined;
  return <Field orientation="horizontal" data-disabled={props.disabled} className={preferenceRow}>
    <Item as="div" inset={false} start={icon && <Icon icon={icon} tone="muted" />}
      label={<SettingsLabel htmlFor={id} className="cursor-pointer after:absolute after:inset-0">{label}</SettingsLabel>}
      description={description && <FieldDescription id={hint}>{description}</FieldDescription>}
      status={error && <FieldError id={failure}>{error}</FieldError>}
      end={<Switch id={id} className={cn("any-pointer-coarse:-my-(--pds-item-padding)", className)}
        aria-describedby={[hint, failure].filter(Boolean).join(" ") || undefined} {...props} />} />
  </Field>;
}

export function SettingsAction({ icon, children, detail, showChevron = true, className, ...props }: ComponentProps<typeof Button> & {
  icon?: LucideIcon; detail?: ReactNode; showChevron?: boolean;
}) {
  return <Button type="button" variant="ghost" size="item"
    className={cn(preferenceRow, className)} {...props}>
    <Item inset={false} start={icon && <Icon icon={icon} tone={showChevron ? "muted" : "inherit"} />} label={children} value={detail}
      end={showChevron && <Icon icon={ChevronRight} size="inline" tone="muted" className="group-aria-expanded/button:rotate-90" />} />
  </Button>;
}

export function SettingsDisclosure({ icon, label, value, children, ...state }: DisclosureState & {
  icon: LucideIcon; label: string; value: ReactNode; children: ReactNode;
}) {
  return <Disclosure {...state}>
    <DisclosureTrigger asChild>
      <SettingsAction icon={icon} detail={value}>{label}</SettingsAction>
    </DisclosureTrigger>
    <DisclosureContent className="flex flex-col gap-2 pt-1 pb-4 wrap-anywhere">
      {children}
    </DisclosureContent>
  </Disclosure>;
}

export function SettingsHelp({ title, children }: { title: string; children: ReactNode }) {
  return <Disclosure className={cn(typeStyle.note, "wrap-anywhere text-muted-foreground")}>
    <DisclosureTrigger row className="text-muted-foreground">{title}</DisclosureTrigger>
    <DisclosureContent className="flex flex-col gap-2 pb-3 leading-relaxed">{children}</DisclosureContent>
  </Disclosure>;
}

export function SettingsGroup({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return <Stack asChild>
    <section aria-label={label} className={className}>
      {label && <Text asChild variant="control" weight="semibold" className={spacing.inset}><h3>{label}</h3></Text>}
      {children}
    </section>
  </Stack>;
}

export function SettingsSelectRow({ label, icon, labelContent = label, valueLabel, placeholder, children, ...props }: {
  label: string; icon?: LucideIcon; labelContent?: ReactNode; valueLabel?: ReactNode; placeholder?: ReactNode; children: ReactNode;
} & Pick<ComponentProps<typeof Select>, "value" | "onValueChange" | "disabled">) {
  const id = useId();
  return <Select {...props}>
    <Field orientation="horizontal" data-disabled={props.disabled} className={preferenceRow}>
      <Item as="div" inset={false} start={icon && <Icon icon={icon} tone="muted" />}
        label={<SettingsLabel htmlFor={id}>{labelContent}</SettingsLabel>}
        value={<SelectTrigger variant="row" id={id} aria-label={label}>
          <SelectValue placeholder={placeholder}>{valueLabel}</SelectValue>
        </SelectTrigger>}
        end={<Icon icon={ChevronDown} size="inline" tone="muted" className="pointer-events-none" />} />
    </Field>
    <SelectContent align="end" className="min-w-32 max-w-[min(20rem,var(--radix-select-content-available-width))]">
      <SelectGroup>{children}</SelectGroup>
    </SelectContent>
  </Select>;
}
