import { useEffect } from "react";
import type { PinkyAction, QuestionAnswer } from "@palmagent/shared";
import { usePinkyActivity } from "@/hooks/remote-operations";
import { usePinkyLanguage } from "@/pinky-language";
import { toast } from "@/shared/ui/toaster";
import { useUpdateState } from "@/update-state";

export function useActivityControls(room: string, enabled: boolean, running: boolean, changed?: number) {
  const ko = usePinkyLanguage() === "ko";
  const {query, action, pending} = usePinkyActivity(room, enabled, running);
  const [drafts, setDrafts] = useUpdateState<Record<string, QuestionAnswer[]>>("pinky-answers:" + room, {});
  const { refetch } = query;
  useEffect(() => { if (enabled) void refetch(); }, [changed, enabled, refetch]);
  const jobs = query.data?.jobs ?? [];
  const prompts = jobs.flatMap(job => job.prompts);
  // The transcript can unmount a question while the user reads earlier messages.
  useEffect(() => {
    if (query.data) setDrafts(previous => {
      const pending = new Set(query.data.jobs.flatMap(job => job.prompts.map(p => p.id)));
      return Object.keys(previous).every(id => pending.has(id)) ? previous
        : Object.fromEntries(Object.entries(previous).filter(([id]) => pending.has(id)));
    });
  }, [query.data]);
  function updateDraft(id: string, answers: QuestionAnswer[]) {
    setDrafts(previous => ({ ...previous, [id]: answers }));
  }
  function act(input: PinkyAction, done?: () => void) {
    void action.mutateAsync(input).then(done, () => toast({
      title: ko ? "작업 상태가 변경되었거나 요청을 전달하지 못했어요." : "Couldn’t confirm delivery. Check activity.",
      variant: "destructive",
    }));
  }
  return { room, jobs, drafts, updateDraft, act, query,
    pending: (id?: string) => pending.some(input => input.type === "policy" ? id === undefined : input.id === id),
    find: (id: string) => prompts.find(p => p.id === id), count: prompts.length + (query.data?.earlierDecisionRoom ? 1 : 0),
    answer: (id: string, text: string) =>
      action.mutateAsync({ type: "answer", id, answers: [{ question: "", selected: [], notes: text }] }) };
}
export type ActivityControls = ReturnType<typeof useActivityControls>;
