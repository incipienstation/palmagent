import { useRef, useState } from "react";
import { ComposerAction } from "./ComposerPrimitives";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { haptic, useLongPress } from "../hooks/useLongPress";
import { cn } from "../lib/utils";

// Only an existing task exposes a choice. Pinky can queue internally while
// another worker is busy without offering the user a delivery mode.
export function hasDeliveryMenu(conversation: "task" | "pinky" | "new" | "side", action: "send" | "save" | "stop") {
  return conversation === "task" && action === "send";
}

export function SendControl({ mode, onMode, onSend, disabled, sendDisabled }: {
  mode: "send" | "queue"; onMode: (mode: "send" | "queue") => void;
  onSend: () => void; disabled: boolean; sendDisabled: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const press = useLongPress(() => {
    // A touch hold can open this menu without focusing the compact composer.
    // Restore trigger focus only when it owned focus before the menu opened.
    returnFocus.current = document.activeElement === button.current;
    setOpen(true);
  }, () => { if (!sendDisabled) onSend(); }, disabled);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverAnchor asChild>
      <ComposerAction ref={button} intent={mode} className={cn("relative touch-pan-y select-none [-webkit-touch-callout:none]", press.pressing && "scale-95")}
        disabled={disabled} aria-disabled={disabled || sendDisabled} aria-label={mode === "send" ? "Send now" : "Add to queue"}
        aria-haspopup="dialog" aria-expanded={open} aria-keyshortcuts="ArrowDown Shift+F10" title="Hold or press Arrow Down to choose Send or Queue" {...press.handlers} />
    </PopoverAnchor>
    <PopoverContent onOpenAutoFocus={press.onOpenAutoFocus} onFocusOutside={press.onFocusOutside} onCloseAutoFocus={event => {
      event.preventDefault();
      // Exit animation can finish after the user has returned to their draft.
      if (returnFocus.current && !(document.activeElement instanceof HTMLTextAreaElement)) button.current?.focus();
    }} side="top" align="end" className="w-64 p-2" aria-label="Message delivery">
      <ToggleGroup type="single" value={mode} aria-label="Message delivery mode" onValueChange={value => {
        if (value !== "send" && value !== "queue") return;
        if (value !== mode) { haptic("select"); onMode(value); }
        setOpen(false);
      }}>
        <ToggleGroupItem value="send">Send now</ToggleGroupItem>
        <ToggleGroupItem value="queue">Queue</ToggleGroupItem>
      </ToggleGroup>
    </PopoverContent>
  </Popover>;
}
