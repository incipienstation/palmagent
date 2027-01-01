import { Pending } from "@/shared/ui/spinner";
import type { ReactNode } from "react";
import type { ConversationContentRef, TranscriptRow } from "@palmagent/shared";
import { useConversationContent } from "../model/useConversationDetails";
import { Button } from "@/shared/ui/button";
import { Alert } from "@/shared/ui/alert";

export function ConversationContent({ taskId, content, preview, render, wrapPreview }: {
  taskId: string; content: ConversationContentRef; preview?: ReactNode; render: (row: TranscriptRow) => ReactNode;
  wrapPreview?: (placeholder: ReactNode) => ReactNode;
}) {
  const query = useConversationContent(taskId, content);
  if (query.data) return render(query.data);
  const placeholder = <div className="mb-3 flex flex-col items-start gap-2">
    {preview}
    {query.isError && <Alert variant="destructive">Couldn’t load the full content. Try again after the message finishes updating.</Alert>}
    <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
      {query.isFetching ? <Pending>Loading content…</Pending> : content.label}
    </Button>
  </div>;
  return wrapPreview ? wrapPreview(placeholder) : placeholder;
}
