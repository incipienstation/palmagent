import { typeStyle } from "@/shared/ui/tokens/foundations"
import * as React from "react"
import { cn } from "@/shared/lib/utils"

function Message({
  className,
  align = "start",
  ...props
}: React.ComponentProps<"div"> & { align?: "start" | "end" }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn(
        typeStyle.reading, "group/message relative flex w-full min-w-0 gap-2 font-sans leading-6 text-strong [overflow-wrap:anywhere] data-[align=end]:flex-row-reverse",
        className
      )}
      {...props}
    />
  )
}

function MessageContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        "flex w-full min-w-0 flex-col gap-2.5 wrap-break-word group-data-[align=end]/message:*:data-slot:self-end",
        className
      )}
      {...props}
    />
  )
}

function MessageHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-header"
      className={cn(
        "flex max-w-full min-w-0 items-center px-3 text-xs font-medium text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Message,
  MessageContent,
  MessageHeader,
}
