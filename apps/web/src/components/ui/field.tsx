import { Slot } from "radix-ui"
import { useId, useMemo } from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { spacing, typeStyle } from "@/design-system/tokens/foundations"

import { Label } from "@/components/ui/label"

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn(
        "group/field-group @container/field-group flex w-full flex-col gap-6 data-[slot=checkbox-group]:gap-3 [&>[data-slot=field-group]]:gap-4",
        className
      )}
      {...props}
    />
  )
}

const fieldVariants = cva(
  cn(spacing.compact, "group/field flex min-w-0 w-full data-[invalid=true]:text-destructive"),
  {
    variants: {
      orientation: {
        vertical: ["flex-col [&>*]:w-full [&>.sr-only]:w-auto"],
        horizontal: [
          "flex-row items-center",
          "[&>[data-slot=field-label]]:flex-auto",
          "has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
        ],
        responsive: [
          "flex-col @md/field-group:flex-row @md/field-group:items-center [&>*]:w-full @md/field-group:[&>*]:w-auto [&>.sr-only]:w-auto",
          "@md/field-group:[&>[data-slot=field-label]]:flex-auto",
          "@md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
        ],
      },
    },
    defaultVariants: {
      orientation: "vertical",
    },
  }
)

function Field({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  )
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn(
        "group/field-content flex min-w-0 flex-1 flex-col gap-1 leading-snug wrap-anywhere",
        className
      )}
      {...props}
    />
  )
}

function FieldLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn(
        typeStyle.control, "group/field-label peer/field-label flex w-fit gap-2 wrap-anywhere group-data-[disabled=true]/field:opacity-50",
        "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col has-[>[data-slot=field]]:rounded-2xl has-[>[data-slot=field]]:border [&>*]:data-[slot=field]:p-4",
        "has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5 dark:has-data-[state=checked]:bg-primary/10",
        className
      )}
      {...props}
    />
  )
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        typeStyle.detail, "text-muted-foreground wrap-anywhere",
        "[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

function FieldError({
  className,
  children,
  errors,
  ...props
}: React.ComponentProps<"div"> & {
  errors?: Array<{ message?: string } | undefined>
}) {
  const content = useMemo(() => {
    if (children) {
      return children
    }

    if (!errors?.length) {
      return null
    }

    const uniqueErrors = [
      ...new Map(errors.map((error) => [error?.message, error])).values(),
    ]

    if (uniqueErrors?.length == 1) {
      return uniqueErrors[0]?.message
    }

    return (
      <ul className="ml-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map(
          (error, index) =>
            error?.message && <li key={index}>{error.message}</li>
        )}
      </ul>
    )
  }, [children, errors])

  if (!content) {
    return null
  }

  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn(typeStyle.detail, "text-destructive wrap-anywhere", className)}
      {...props}
    >
      {content}
    </div>
  )
}

// A single control owns the id. Keep the optional action outside the label and focus target.
function FormField({ id, label, description, error, disabled, action, children, className, variant = "default" }: {
  id?: string
  label: React.ReactNode
  description?: React.ReactNode
  error?: React.ReactNode
  disabled?: boolean
  action?: React.ReactNode
  children: React.ReactElement
  className?: string
  variant?: "default" | "settings"
}) {
  const generated = useId()
  const controlId = id ?? generated
  const message = error || description
  const props = {
    id: controlId,
    disabled,
    "aria-invalid": !!error || undefined,
    "aria-describedby": message ? controlId + "-feedback" : undefined,
  }
  const input = <Slot.Root {...props}>{children}</Slot.Root>
  return <Field data-invalid={!!error} data-disabled={disabled}
    className={cn(variant === "settings" && "px-px py-(--pds-item-padding)", className)}>
    <FieldLabel htmlFor={controlId} className={variant === "settings" ? typeStyle.reading : undefined}>{label}</FieldLabel>
    {action ? <div className={cn(spacing.compact, "flex min-w-0 items-center")}>{input}{action}</div> : input}
    {error ? <FieldError id={props["aria-describedby"]}>{error}</FieldError> :
      description && <FieldDescription id={props["aria-describedby"]}>{description}</FieldDescription>}
  </Field>
}

export {
  FormField,
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldContent,
}
