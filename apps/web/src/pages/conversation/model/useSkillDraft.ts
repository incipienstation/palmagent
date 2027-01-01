import type { Dispatch, SetStateAction } from "react";
import { SelectedSkillsSchema, type SkillSelection } from "@palmagent/shared";
import { useDraft } from "@/hooks/useDraft";

function parseSkillDraft(raw: string): SkillSelection[] {
  try { return SelectedSkillsSchema.parse(JSON.parse(raw || "[]")) ?? []; } catch { return []; }
}
export function useSkillDraft(key: string): [SkillSelection[], Dispatch<SetStateAction<SkillSelection[]>>] {
  const [raw, setRaw] = useDraft(key);
  return [parseSkillDraft(raw), next => setRaw(current => {
    const values = typeof next === "function" ? next(parseSkillDraft(current)) : next;
    return values.length ? JSON.stringify(values) : "";
  })];
}
