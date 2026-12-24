import type { ReactNode } from "react";
import { Reply, X } from "lucide-react";
import type { PinkyReplyTarget } from "@palmagent/shared";
import { IconButton } from "@/components/ui/button";
import { usePinkyLanguage } from "@/pinky-language";

export function PinkyReplyPreview({ target, busy, onClose, children }: {
  target: PinkyReplyTarget; children?: ReactNode; busy: boolean; onClose: () => void;
}) {
  const ko = usePinkyLanguage() === "ko";
  return <div className="flex min-w-0 items-center gap-1 rounded-2xl bg-muted py-1 pr-1 pl-3">
    <Reply className="mr-1 size-4 shrink-0 text-primary" aria-hidden />
    <div role="status" className="min-w-0 flex-1 border-l-2 border-primary pl-2 text-sm">
      <div className="text-xs font-medium text-primary">{target.role === "assistant" ? "Pinky" : ko ? "나" : "You"}</div>
      <p className="truncate">{target.text.split("\n", 1)[0]}</p>
    </div>
    {children}
    {/* Keep an empty editor expanded until the click reaches this button. */}
    <IconButton aria-label={ko ? "답장 취소" : "Cancel reply"} disabled={busy}
      onMouseDown={event => event.preventDefault()} onClick={onClose}><X /></IconButton>
  </div>;
}
