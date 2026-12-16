import { usePinkyLanguage } from "../pinky-language";
import { PinkyChatActions } from "./PinkyChatActions";
import { ChevronDown, ShieldCheck, Terminal, X } from "lucide-react";
import { useContext, useState } from "react";
import type { PermissionRequest } from "@palmagent/shared";
import type { TaskActionKind } from "../task-activity";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Icon, Inline, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceCollapsibleContent, TraceLine, TraceTitle, TraceIcon } from "./ui/trace";
import { Spinner } from "./ui/spinner";

export interface ApprovalControls {
  request?: PermissionRequest;
  busy: boolean;
  action?: TaskActionKind;
  onDecision: (decision: "approve" | "deny") => void;
}

export function requestedAction(request: Record<string, unknown>, prompt = false, ko = false) {
  const input = request.input && typeof request.input === "object" ? request.input as Record<string, unknown> : request;
  const command = Array.isArray(input.command) ? input.command.join(" ") : input.command;
  if (typeof command === "string" && command) {
    return { command, title: <>{prompt && !ko && "Run "}<code className="text-xs whitespace-pre-wrap">{command}</code>{prompt && (ko ? " 실행을 허용할까요?" : "?")}</> };
  }
  const path = [input.file_path, input.path].find(value => typeof value === "string" && value.length);
  const tool = typeof request.tool === "string" ? request.tool : (ko ? "요청한 작업" : "Requested action");
  return { title: <>{tool}{typeof path === "string" && <> · <code className="whitespace-pre-wrap">{path}</code></>}</> };
}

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

function RequestDetails({ full, command }: { full: string; command?: string }) {
  const ko = usePinkyLanguage() === "ko";
  const data = <pre className="p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{full}</pre>;
  return <ScrollArea className="max-h-48 rounded-lg bg-muted" viewportProps={{ tabIndex: 0, "aria-label": ko ? "요청 세부 정보" : "Request details", className: "overscroll-auto" }}>
    {command ? <>
      <pre className="p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{command}</pre>
      <details><summary className="w-fit cursor-pointer p-2 text-xs">{ko ? "요청 데이터" : "Request data"}</summary>{data}</details>
    </> : data}
  </ScrollArea>;
}

export function ApprovalCard({ busy, action, request, onDecision }: ApprovalControls) {
  const ko = usePinkyLanguage() === "ko";
  const permissionNeeded = ko ? "권한이 필요해요" : "Permission needed";
  const [expanded, setExpanded] = useState(false);
  const sending = action === "approve" || action === "deny";
  const preview = request && requestedAction({ ...request }, true, ko);
  return <Collapsible open={expanded} onOpenChange={setExpanded} className="@container">
    <Surface data-approval-card aria-label={permissionNeeded} aria-busy={busy} tabIndex={-1}
      className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border bg-transparent px-2.5 py-2 font-sans text-sm outline-none focus-visible:control-focus @lg:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Icon icon={Terminal} size="inline" className="mt-0.5 self-start" />
      <Stack gap="related">
        <Text variant="control" className="line-clamp-3 whitespace-pre-wrap wrap-anywhere">
          {preview?.title ?? permissionNeeded}
        </Text>
        {request?.reason && <Text variant="detail" muted className="line-clamp-2 wrap-anywhere">{request.reason}</Text>}
        {request && <CollapsibleTrigger asChild>
          <Button type="button" variant="link" size="sm" className="self-start px-0">
            {expanded ? (ko ? "세부 정보 접기" : "Hide details") : preview?.command ? (ko ? "명령 전체 보기" : "View full command") : (ko ? "요청 전체 보기" : "View full request")}
            <ChevronDown data-icon="inline-end" className="group-aria-expanded/button:rotate-180" />
          </Button>
        </CollapsibleTrigger>}
      </Stack>
      {request && <CollapsibleContent className="col-span-full min-w-0 @lg:row-start-2">
        <RequestDetails command={preview?.command} full={JSON.stringify(request, null, 2)} />
      </CollapsibleContent>}
      <Inline wrap className="col-span-full justify-end @lg:col-span-1 @lg:col-start-3 @lg:row-start-1">
        <Button variant="outline" disabled={busy} onClick={() => onDecision("deny")}>{ko ? "거부" : "Deny"}</Button>
        <Button disabled={busy} onClick={() => onDecision("approve")}>{request?.tool === "permissions" ? (ko ? "이번 응답 동안 허용" : "Allow for this turn") : (ko ? "한 번 허용" : "Allow once")}</Button>
      </Inline>
      {sending && <div role="status" className="col-span-full flex items-center gap-2 text-xs text-muted-foreground"><Spinner />{action === "approve" ? (ko ? "허용 중…" : "Approving…") : (ko ? "거부 중…" : "Denying…")}</div>}
    </Surface>
  </Collapsible>;
}
