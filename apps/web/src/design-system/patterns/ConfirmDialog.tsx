import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { returnFocusTo, type FocusReturn } from "./FocusReturn";

type Props = Pick<ComponentProps<typeof AlertDialog>, "open" | "onOpenChange"> & {
  trigger?: ReactElement;
  title: ReactNode;
  description: ReactNode;
  cancel?: string;
  confirm: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  returnFocus?: FocusReturn;
  children?: ReactNode;
  onConfirm: NonNullable<ComponentProps<typeof AlertDialogAction>["onClick"]>;
};

// Radix focuses Cancel first. An asynchronous check can prevent the action's
// default close and keep its error and retry controls in the same dialog.
export function ConfirmDialog({ trigger, title, description, cancel = "Cancel", confirm, destructive,
  disabled, busy, returnFocus, children, onConfirm, ...root }: Props) {
  return <AlertDialog {...root}>
    {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
    <AlertDialogContent onCloseAutoFocus={returnFocusTo(returnFocus)}>
      <AlertDialogHeader className="wrap-anywhere">
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        {children}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>{cancel}</AlertDialogCancel>
        <AlertDialogAction variant={destructive ? "destructive" : "default"} disabled={disabled} pending={!!busy} onClick={onConfirm}>
          {confirm}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
