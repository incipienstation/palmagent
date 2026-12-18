import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { CenteredHeader } from "../patterns/Page";

export function PinkyHeader({ title, activity, leading, trailing, status, as: Heading = "h1" }: {
  title: string; activity?: ReactNode; leading?: ReactNode; trailing?: ReactNode; status?: ReactNode; as?: "h1" | "h2";
}) {
  return <CenteredHeader className="pt-[calc(.375rem+var(--safe-top))] pb-1" leading={leading} trailing={trailing}>
    <Heading className="flex min-w-0 max-w-full items-center gap-2 text-base font-semibold">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles aria-hidden className="size-4" /></span>
      {activity ?? <span className="truncate">{title}</span>}
    </Heading>
    {status}
  </CenteredHeader>;
}
