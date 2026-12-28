import { HeaderActions, HeaderTitle, NavigationHeader } from "@/design-system/patterns/NavigationHeader";
import { BackButton } from "@/design-system/patterns/BackButton";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { MoreVertical, Plus } from "lucide-react";
import type { TaskState } from "@palmagent/shared";
import type { useSideChat } from "../hooks/useSideChat";
import { useBlockNavigationGestures } from "../NavigationGestureProvider";
import { ConversationDock } from "@/design-system/product/ConversationDock";
import { useBackLayer } from "../hooks/useBackLayer";
import { Button } from "./ui/button";
import { Feedback } from "@/design-system/patterns/Feedback";
import { ScrollArea } from "./ui/scroll-area";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { ImageTaskContext } from "./ImagePreview";
import { AssistantMessage, UserBubble } from "./ChatMessage";
import { ComposerAction } from "./ComposerPrimitives";
import { ComposerField, useComposerLayout } from "@/design-system/product/ComposerField";
import { WorkingLabel } from "./WorkingLabel";

export function SideChat({ side, task, onClose, onAddToDraft, draftDisabled }: {
  side: ReturnType<typeof useSideChat>; task: TaskState; onClose(): void; onAddToDraft(text: string): void; draftDisabled?: boolean;
}) {
  const { snapshot, draft, setDraft, busy } = side;
  const input = useRef<HTMLTextAreaElement>(null), viewport = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const layout = useComposerLayout(input, { hasDraft: !!draft.trim() });
  useBackLayer(side.open, onClose);
  useBlockNavigationGestures(side.open);
  useEffect(() => {
    if (!side.open) return;
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [side.open]);
  const follow = useCallback(() => {
    if (stick.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, []);
  useLayoutEffect(() => { if (side.open) follow(); }, [side.open, snapshot?.revision, follow]);
  const running = snapshot?.status === "running";
  const error = side.error ?? snapshot?.error;
  const lastMessage = snapshot?.messages.at(-1);
  const streamingText = lastMessage?.role === "assistant" && !!lastMessage.text;
  const ended = snapshot?.status === "ended";
  const ready = snapshot?.status === "idle";
  const cannotSend = !ready || busy || !draft.trim() || task.status === "archived" || task.status === "cancelled";
  const send = () => { stick.current = true; void side.send(); };
  const closed = task.status === "archived" || task.status === "cancelled";
  const mainStatus = task.status === "running" ? "Main task running" :
    task.status === "awaiting_input" || task.status === "awaiting_approval" ? "Main task needs input" :
    task.status === "queued" ? "Main task queued" : closed ? "Main task closed" : task.status === "failed" ? "Main task failed" : "Main task idle";
  return <aside hidden={!side.open} aria-label="Side chat"
    onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}
    className={side.open ? "flex h-full min-w-0 flex-1 flex-col bg-background" : "hidden"}>
    <NavigationHeader className="flex items-center gap-2">
      <BackButton aria-label="Back to main chat" onClick={onClose} />
      <HeaderTitle className="py-1">
        <h2 className="truncate text-sm font-semibold">Side chat</h2>
        <Button variant="link" size="sm" className="h-auto min-w-0 justify-start p-0 text-xs" onClick={onClose}>
          <span className="truncate">{mainStatus}</span>
        </Button>
      </HeaderTitle>
      <HeaderActions className="ml-auto pl-3">
        <span className="text-xs text-muted-foreground">Read only</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-lg" aria-label="Side chat actions"><MoreVertical /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuGroup>
            <DropdownMenuItem disabled={!side.hasSession || busy} onSelect={() => void side.end()}>End side chat</DropdownMenuItem>
          </DropdownMenuGroup></DropdownMenuContent>
        </DropdownMenu>
      </HeaderActions>
    </NavigationHeader>
    <ScrollArea className="dock-scroll flex-1" contentClassName="flex flex-col px-4 pt-[calc(var(--pds-header-height)+0.75rem)] pb-[calc(0.75rem+var(--dock-bottom,0px))]" viewportProps={{
      className: "scroll-pt-(--pds-header-height) scroll-pb-(--dock-bottom)",
      ref: viewport, "aria-label": "Side conversation", onScroll: event => {
        const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
      },
    }}>
      {!snapshot?.messages.length && <p className="text-sm text-muted-foreground">Ask a side question using the current conversation as context.</p>}
      <ImageTaskContext.Provider value={task.taskId}>{snapshot?.messages.map((message, index) => message.role === "user" ?
        <UserBubble key={message.id} text={message.text} /> :
        <AssistantMessage key={message.id} text={message.text} streaming={running && index === snapshot.messages.length - 1}>
          {message.text && !running && <div className="flex items-center">
            <Button variant="ghost" size="sm" disabled={draftDisabled || closed}
              title={draftDisabled ? "Finish editing the queued message first" : undefined}
              onClick={() => onAddToDraft(message.text)}><Plus data-icon="inline-start" />Add to draft</Button>
          </div>}
        </AssistantMessage>)}</ImageTaskContext.Provider>
      {running && !streamingText && !error && <WorkingLabel />}
    </ScrollArea>
    <ConversationDock side floating={!!(side.open && !ended && snapshot)} onResize={follow} feedback={<>
      {error && <Feedback state="error" className="rounded-2xl bg-background"
        retry={!snapshot && !closed ? { label: "Retry connection", busy, onRetry: () => void side.restart() } : undefined}>
        {error}
      </Feedback>}
      {ended && <div className="flex items-center justify-between gap-2">
        <p role="status" className="text-sm text-muted-foreground">Side chat ended</p>
        <Button variant="outline" disabled={busy || closed} onClick={() => void side.restart()}>New side chat</Button>
      </div>}
      {!error && !snapshot && !busy && <Button variant="outline" disabled={closed} onClick={() => void side.restart()}>Retry connection</Button>}
    </>}>
      <ComposerField aria-label="Side message composer" layout={layout} pending={busy}
        input={{
          textarea: input, id: `side-question-${task.taskId}`, "aria-label": "Side question", value: draft,
          onChange: event => setDraft(event.target.value), maxLength: 16000,
          placeholder: busy && !snapshot ? "Opening side chat…" : "Ask a side question…",
          cannotSend, onSend: send,
        }}
        actions={running ? <ComposerAction intent="stop" aria-label="Stop side response" disabled={busy} onClick={() => void side.stop()} /> :
          <ComposerAction aria-label="Send side question" disabled={cannotSend} busy={busy} onClick={send} />} />
    </ConversationDock>
  </aside>;
}
