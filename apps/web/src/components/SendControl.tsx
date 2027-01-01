import { useRef, useState, type RefObject } from "react";
import { ComposerAction } from "./ComposerPrimitives";
import { Popover, PopoverAnchor, PopoverContent } from "@/shared/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import { haptic, useLongPress } from "@/shared/ui/interaction/useLongPress";
import { cn } from "@/shared/lib/utils";

export type DeliveryChoice = {
  mode: "send" | "queue";
  onMode(mode: "send" | "queue"): void;
};

// Even with an empty draft, a hold or Arrow Down can change the delivery mode.
export function SendControl({ textarea, mode, onMode, onSend, disabled, sendDisabled }: DeliveryChoice & {
  textarea: RefObject<HTMLTextAreaElement | null>;
  onSend: () => void;
  disabled: boolean;
  sendDisabled: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const press = useLongPress(() => {
    // A touch hold can open this menu without focusing the composer.
    // Restore trigger focus only when it owned focus before the menu opened.
    returnFocus.current = document.activeElement === button.current;
    setOpen(true);
  }, () => { if (!sendDisabled) onSend(); }, disabled);
  return <Popover open={open} onOpenChange={setOpen}>
    {/* Keep the draft available for a tap to resume editing. */}
    <PopoverAnchor virtualRef={textarea} />
    <ComposerAction ref={button} intent={mode} className={cn("relative touch-pan-y select-none [-webkit-touch-callout:none]", press.pressing && "scale-95")}
      disabled={disabled} aria-disabled={disabled || sendDisabled} aria-label={mode === "send" ? "Send now" : "Add to queue"}
      aria-haspopup="dialog" aria-expanded={open} aria-keyshortcuts="ArrowDown Shift+F10" title="Hold or press Arrow Down to choose Send or Queue" {...press.handlers} />
    <PopoverContent onOpenAutoFocus={press.onOpenAutoFocus} onFocusOutside={press.onFocusOutside} onCloseAutoFocus={event => {
      event.preventDefault();
      // Exit animation can finish after the user has returned to their draft.
      if (returnFocus.current && !(document.activeElement instanceof HTMLTextAreaElement)) button.current?.focus();
    }} side="top" align="end" sideOffset={12} className="w-64 p-2" aria-label="Message delivery">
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
