import { createPortal } from "react-dom";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import * as DismissableLayer from "@radix-ui/react-dismissable-layer";
import { Toaster as Sonner, toast as notify } from "sonner";

import { useTheme } from "../../ThemeProvider";
import { updateToastClearance } from "../../hooks/useToastObstacle";
import { Button } from "./button";

export type ToastOptions = {
  title?: ReactNode;
  description?: ReactNode;
  variant?: "default" | "success" | "info" | "destructive";
  duration?: number;
  /** Fires once when feedback expires, is dismissed, or is replaced. */
  onClose?: (reason: "dismiss" | "expire" | "replace") => void;
  action?: { label: string; onClick: () => void };
};

let counter = 0;
let current: { id: number; close: (reason: "dismiss" | "expire" | "replace") => void } | undefined;

/** Keep transient feedback to one message; callers can still dismiss by id. */
export function toast({ title, description, variant, duration, onClose, action }: ToastOptions): number {
  updateToastClearance();
  if (current) {
    const previous = current;
    previous.close("replace");
    notify.dismiss(previous.id);
  }
  const id = ++counter;
  let closed = false;
  const close = (reason: "dismiss" | "expire" | "replace") => {
    if (closed) return;
    closed = true;
    if (current?.id === id) current = undefined;
    onClose?.(reason);
  };
  current = { id, close };
  notify(title ?? description, {
    id,
    description: title ? description : undefined,
    duration: duration ?? (variant === "destructive" ? 6000 : 2500),
    testId: "toast",
    action: action ? <Button variant="outline" className="mt-2" onClick={action.onClick}>{action.label}</Button> : undefined,
    onDismiss: () => close("dismiss"),
    onAutoClose: () => close("expire"),
  });
  return id;
}

export function dismissToast(id: number) {
  if (current?.id === id) current.close("dismiss");
  notify.dismiss(id);
}

export function useToast() {
  return { toast, dismiss: dismissToast };
}

const bottom = "max(calc(24px + var(--safe-bottom)), var(--toast-obstacle-bottom, 0px), calc(var(--keyboard-inset, 0px) + 24px))";

export function Toaster() {
  return <ToastRegion theme={useTheme().resolved} />;
}

export function ToastRegion({ theme }: { theme: "light" | "dark" | "system" }) {
  const region = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    updateToastClearance();
    const element = region.current;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && current) dismissToast(current.id);
    };
    element?.addEventListener("keydown", dismissOnEscape);
    window.addEventListener("resize", updateToastClearance);
    window.visualViewport?.addEventListener("resize", updateToastClearance);
    window.visualViewport?.addEventListener("scroll", updateToastClearance);
    return () => {
      element?.removeEventListener("keydown", dismissOnEscape);
      window.removeEventListener("resize", updateToastClearance);
      window.visualViewport?.removeEventListener("resize", updateToastClearance);
      window.visualViewport?.removeEventListener("scroll", updateToastClearance);
    };
  }, []);

  // Keep the live region outside the app root. Otherwise modal aria hiding
  // keeps that root exposed, including route views mounted during drawer exit.
  return createPortal(<DismissableLayer.Branch asChild><Sonner ref={region} theme={theme} position="bottom-center" visibleToasts={1}
    closeButton={false} swipeDirections={["bottom"]}
    offset={{ bottom }} mobileOffset={{ bottom }}
    style={{ zIndex: "var(--pds-layer-toast)", fontFamily: "inherit", width: "min(400px, calc(100vw - 32px))", left: "50%", right: "auto", transform: "translateX(-50%)", pointerEvents: "none" }}
    toastOptions={{ unstyled: true, className: "compact-toast" }} /></DismissableLayer.Branch>, document.body);
}
