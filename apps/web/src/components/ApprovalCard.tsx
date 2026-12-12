import { PinkyChatActions } from "./PinkyQuickReply";
import { ChevronDown, ShieldCheck, Terminal, X } from "lucide-react";
import { useContext, useState } from "react";
import type { PermissionRequest } from "@palmagent/shared";
import type { TaskActionKind } from "../task-activity";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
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
    return { command, title: <>{prompt && "Run "}<code className="text-xs whitespace-pre-wrap">{command}</code>{prompt && "?"}</> };
  }
  const path = [input.file_path, input.path].find(value => typeof value === "string" && value.length);
  const tool = typeof request.tool === "string" ? request.tool : "Requested action";
  return { title: <>{tool}{typeof path === "string" && <> · <code className="whitespace-pre-wrap">{path}</code></>}</> };
}

export function ApprovalRequest({ payload, full, expanded, onToggle, decision }: {
  payload: Record<string, unknown>; full: string; expanded?: boolean; onToggle?: () => void; decision?: "approve" | "deny";
}) {
  const [localOpen, setLocalOpen] = useState(false);
  if (useContext(PinkyChatActions)) return <p className="mb-2 px-2 text-sm text-muted-foreground">
    {decision === "approve" ? "Permission granted" : decision === "deny" ? "Permission denied" : "Permission requested"}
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

function RequestDetails({ full, command }: { full: string; command?: string }) {
  const data = <pre className="p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{full}</pre>;
  return <ScrollArea className="max-h-48 rounded-lg bg-muted" viewportProps={{ tabIndex: 0, "aria-label": "Request details", className: "overscroll-auto" }}>
    {command ? <>
      <pre className="p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{command}</pre>
      <details><summary className="w-fit cursor-pointer p-2 text-xs">Request data</summary>{data}</details>
    </> : data}
  </ScrollArea>;
}

export function ApprovalCard({ busy, action, request, onDecision }: ApprovalControls) {
  const [expanded, setExpanded] = useState(false);
  const sending = action === "approve" || action === "deny";
  const preview = request && requestedAction({ ...request }, true);
  return <Collapsible open={expanded} onOpenChange={setExpanded} className="@container">
    <Item variant="outline" size="xs" data-approval-card aria-label="Permission needed" aria-busy={busy} tabIndex={-1}
      className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] font-sans @lg:grid-cols-[auto_minmax(0,1fr)_auto]">
      <ItemMedia variant="icon" className="self-start"><Terminal aria-hidden /></ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full whitespace-pre-wrap wrap-anywhere line-clamp-3">
          {preview?.title ?? "Permission needed"}
        </ItemTitle>
        {request?.reason && <ItemDescription className="wrap-anywhere">{request.reason}</ItemDescription>}
        {request && <CollapsibleTrigger asChild>
          <Button type="button" variant="link" size="sm" className="self-start px-0">
            {expanded ? "Hide details" : preview?.command ? "View full command" : "View full request"}
            <ChevronDown data-icon="inline-end" className="group-aria-expanded/button:rotate-180" />
          </Button>
        </CollapsibleTrigger>}
      </ItemContent>
      {request && <CollapsibleContent className="col-span-full min-w-0 @lg:row-start-2">
        <RequestDetails command={preview?.command} full={JSON.stringify(request, null, 2)} />
      </CollapsibleContent>}
      <ItemActions className="col-span-full justify-end @lg:col-span-1 @lg:col-start-3 @lg:row-start-1">
        <Button variant="outline" disabled={busy} onClick={() => onDecision("deny")}>Deny</Button>
        <Button disabled={busy} onClick={() => onDecision("approve")}>{request?.tool === "permissions" ? "Allow for this turn" : "Allow once"}</Button>
      </ItemActions>
      {sending && <div role="status" className="col-span-full flex items-center gap-2 text-xs text-muted-foreground"><Spinner />{action === "approve" ? "Approving…" : "Denying…"}</div>}
    </Item>
  </Collapsible>;
}
