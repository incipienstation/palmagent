import type { ReactNode } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message as MessageRoot, MessageContent, MessageHeader } from "@/components/ui/message";
import { cn } from "@/lib/utils";
import { spacing, typeStyle } from "../tokens/foundations";

type MessageProps =
  | { author: "assistant"; children: ReactNode; actions?: ReactNode }
  | { author: "user"; children?: ReactNode; pinky?: boolean; meta?: string; skills?: ReactNode;
      attachments?: ReactNode[]; photosOnly?: boolean; landscapePair?: boolean };

// Media resolution and markdown parsing belong to the conversation. Layout,
// including photo-only messages without an empty bubble, is shared.
export function Message(props: MessageProps) {
  if (props.author === "assistant") return <MessageRoot className="pds-reply mb-(--pds-space-group) leading-relaxed">
    <MessageContent>{props.children}{props.actions}</MessageContent>
  </MessageRoot>;

  const { children, pinky, meta, skills, attachments, photosOnly, landscapePair } = props;
  const tiled = attachments && attachments.length > 1;
  const files = !photosOnly && !!attachments?.length;
  return <MessageRoot align="end" role="group" aria-label="Your message" className="mb-(--pds-space-group)">
    <MessageContent className={photosOnly ? "gap-1.5" : undefined}>
      {meta && <MessageHeader>
        <span data-message-surface="" className={cn(typeStyle.note, "rounded bg-muted px-1.5 py-px text-muted-foreground")}>{meta}</span>
      </MessageHeader>}
      {photosOnly && attachments && <div data-message-gallery="" className={cn("self-end", tiled
        ? ["grid w-full max-w-lg gap-1.5", attachments.length === 3 ? "grid-cols-3" : "grid-cols-2"]
        : "flex w-full max-w-[min(88%,32rem)] justify-end", landscapePair && "[&>button]:aspect-video")}>
        {attachments}
      </div>}
      {(children || skills || files) ? <Bubble align="end" variant={pinky ? "default" : "muted"} className="max-w-[min(88%,34rem)]">
        <BubbleContent data-message-surface="" className={cn("pds-bubble leading-relaxed whitespace-pre-wrap rounded-(--pds-radius-message) py-2.5 [overflow-wrap:anywhere]", pinky && "py-2")}>
          {skills}{children}
          {files && <div className={cn("flex min-w-0 flex-wrap", spacing.compact)}>{attachments}</div>}
        </BubbleContent>
      </Bubble> : null}
    </MessageContent>
  </MessageRoot>;
}
