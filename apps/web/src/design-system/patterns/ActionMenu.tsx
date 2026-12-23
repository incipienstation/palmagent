import { createContext, useContext, useRef, type ComponentProps } from "react";
import { DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { preserveNewFocus } from "./FocusReturn";

const TransferFocus = createContext<(() => void) | null>(null);

// Menu content can disappear before the destination dialog mounts. Record the
// handoff synchronously on selection, scoped to this instance of the menu.
export function ActionMenu({ children, ...props }: Omit<ComponentProps<typeof DropdownMenuContent>, "onCloseAutoFocus">) {
  const transferring = useRef(false);
  return <DropdownMenuContent {...props} onCloseAutoFocus={event => {
    if (transferring.current) event.preventDefault();
    else preserveNewFocus(event);
    transferring.current = false;
  }}>
    <TransferFocus.Provider value={() => { transferring.current = true; }}>
      {children}
    </TransferFocus.Provider>
  </DropdownMenuContent>;
}

// A sibling overlay owns focus until it dismisses. Give that overlay the
// persistent menu trigger (or a list fallback) as its returnFocus target.
export function OpenOverlayItem({ onOpen, ...props }: Omit<ComponentProps<typeof DropdownMenuItem>, "onSelect"> & {
  onOpen: () => void;
}) {
  const transfer = useContext(TransferFocus);
  return <DropdownMenuItem {...props} onSelect={() => {
    transfer?.();
    onOpen();
  }} />;
}
