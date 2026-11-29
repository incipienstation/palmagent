import { ChevronDown, ShieldCheck, Terminal, X } from "lucide-react";
import { useState } from "react";
import type { PermissionRequest } from "@palmagent/shared";
import type { TaskActionKind } from "../task-activity";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Item, ItemMedia, ItemContent, ItemTitle, ItemDescription, ItemActions } from "./ui/item";
import { Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceCollapsibleContent, TraceLine, TraceTitle, TraceIcon } from "./ui/trace";
import { Spinner } from "./ui/spinner";

export interface ApprovalControls {
  request?: PermissionRequest;
  busy: boolean;
  action?: TaskActionKind;
  onDecision: (decision: "approve" | "deny") => void;
}

function requestedAction(request: Record<string, unknown>, prompt = false) {
  const input = request.input && typeof request.input === "object" ? request.input as Record<string, unknown> : request;
  const command = Array.isArray(input.command) ? input.command.join(" ") : input.command;
  if (typeof command === "string" && command) {
    return <>{prompt && "Run "}<code className="text-xs whitespace-pre-wrap">{command}</code>{prompt && "?"}</>;
  }
  const detail = [input.file_path, input.path].find(value => typeof value === "string" && value.length);
  const tool = typeof request.tool === "string" ? request.tool : "Requested action";
  return <>{tool}{typeof detail === "string" && <> · <code className="whitespace-pre-wrap">{detail}</code></>}</>;
}

export function ApprovalRequest({ payload, full, expanded, onToggle, decision }: {
  payload: Record<string, unknown>; full: string; expanded?: boolean; onToggle?: () => void; decision?: "approve" | "deny";
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const Icon = decision === "deny" ? X : ShieldCheck;
  return <Trace className="mb-3 font-sans">
    <TraceCollapsible open={expanded ?? localOpen} onOpenChange={onToggle ?? setLocalOpen}>
      <TraceCollapsibleTrigger className="min-h-11">
        <TraceLine><TraceIcon><Icon /></TraceIcon>
          <TraceTitle className="whitespace-normal wrap-anywhere">{decision === "approve" ? (payload.tool === "permissions" ? "Allowed for this turn" : "Allowed once") : decision === "deny" ? "Denied" : "Permission requested"} · {requestedAction(payload)}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent><RequestDetails full={full} /></TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>;
}

function RequestDetails({ full }: { full: string }) {
  return <ScrollArea className="max-h-48 rounded-lg bg-muted" viewportProps={{ tabIndex: 0, "aria-label": "Request details", className: "overscroll-auto" }}>
    <pre className="p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{full}</pre>
  </ScrollArea>;
}

export function ApprovalCard({ busy, action, request, onDecision }: ApprovalControls) {
  const [expanded, setExpanded] = useState(false);
  const sending = action === "approve" || action === "deny";
  return <Item variant="outline" size="sm" data-approval-card aria-label="Permission needed" aria-busy={busy} tabIndex={-1}
    className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 rounded-xl px-2.5 py-2 font-sans">
    <ItemMedia variant="icon"><Terminal aria-hidden /></ItemMedia>
    <ItemContent className="min-w-0">
      <ItemTitle className="block line-clamp-none w-full wrap-anywhere">
        {request ? <button type="button" aria-label="Request details" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="min-h-8 w-full rounded text-left focus-visible:ring-2">{requestedAction({ ...request }, true)} <ChevronDown aria-hidden className="inline size-3" /></button> : "Permission needed"}
      </ItemTitle>
      {request?.reason && <ItemDescription className="line-clamp-none wrap-anywhere">{request.reason}</ItemDescription>}
    </ItemContent>
    <ItemActions className="gap-1">
      <Button size="sm" variant="outline" className="relative h-8 rounded-xl px-2 after:absolute after:-inset-y-1.5 after:inset-x-0" disabled={busy} onClick={() => onDecision("deny")}>Deny</Button>
      <Button size="sm" className="relative h-8 rounded-xl px-2 after:absolute after:-inset-y-1.5 after:inset-x-0" disabled={busy} onClick={() => onDecision("approve")}>{request?.tool === "permissions" ? "Allow for this turn" : "Allow once"}</Button>
    </ItemActions>
    {expanded && <div className="col-span-full min-w-0"><RequestDetails full={JSON.stringify(request, null, 2)} /></div>}
    {sending && <div role="status" className="col-span-full flex items-center gap-2 text-xs text-muted-foreground"><Spinner />{action === "approve" ? "Approving…" : "Denying…"}</div>}
  </Item>;
}
