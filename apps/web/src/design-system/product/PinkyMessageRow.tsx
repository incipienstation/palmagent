import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

export const pinkyBubbleStyle = (self?: boolean) => cn("min-w-0 [&_[data-slot=message]]:mb-0 [&_[data-slot=bubble]]:max-w-full",
  !self && "rounded-3xl bg-muted px-4 py-2.5");

export function PinkyMessageRow({ self, quote, replies, children }: {
  self?: boolean; quote?: ReactNode; replies?: ReactNode; children: ReactNode;
}) {
  return <div className={cn("mb-2 flex min-w-0 flex-col items-start", self && "items-end")}>
    {quote}
    <div className={cn("group/reply flex max-w-[96%] min-w-0 items-end gap-1 @min-[30rem]/conversation:max-w-[89%]", self && "flex-row-reverse")}>
      {children}
    </div>
    {replies}
  </div>;
}
