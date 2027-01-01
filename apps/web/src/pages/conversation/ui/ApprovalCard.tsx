import { usePinkyLanguage } from "@/pinky-language";
import { PinkyChatActions } from "./pinky/PinkyChatActions";
import { ShieldCheck, X } from "lucide-react";
import { useContext, useState } from "react";
import { requestedAction, RequestDetails } from "@/design-system/product/Decision";
import { Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceCollapsibleContent, TraceLine, TraceTitle, TraceIcon } from "@/shared/ui/trace";

export function ApprovalRequest({ payload, full, expanded, onToggle, decision }: {
  payload: Record<string, unknown>; full: string; expanded?: boolean; onToggle?: () => void; decision?: "approve" | "deny";
}) {
  const korean = usePinkyLanguage() === "ko";
  const [localOpen, setLocalOpen] = useState(false);
  if (useContext(PinkyChatActions)) return <p className="mb-2 px-2 text-sm text-muted-foreground">
    {decision === "approve" ? (korean ? "권한을 허용했어요" : "Permission granted")
      : decision === "deny" ? (korean ? "권한을 거부했어요" : "Permission denied")
      : (korean ? "권한 요청" : "Permission requested")}
  </p>;
  const Icon = decision === "deny" ? X : ShieldCheck;
  return <Trace className="mb-3 font-sans">
    <TraceCollapsible open={expanded ?? localOpen} onOpenChange={onToggle ?? setLocalOpen}>
      <TraceCollapsibleTrigger className="min-h-11">
        <TraceLine><TraceIcon><Icon /></TraceIcon>
          <TraceTitle className="line-clamp-3 whitespace-normal wrap-anywhere">{decision === "approve" ? (payload.tool === "permissions" ? "Allowed for this turn" : "Allowed once") : decision === "deny" ? "Denied" : "Permission requested"} · {requestedAction(payload).title}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent><RequestDetails full={full} /></TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}
