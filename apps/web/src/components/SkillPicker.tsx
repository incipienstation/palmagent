import { nextOption, OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { Feedback } from "@/design-system/patterns/Feedback";
import { useEffect, useId, useState, type Dispatch, type SetStateAction, type KeyboardEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { SkillIcon } from "./SkillChips";
import { Square } from "lucide-react";
import { SelectedSkillsSchema, type AvailableSkill, type SkillContext, type SkillSelection } from "@palmagent/shared";
import { skillsQueryOptions } from "../client-queries";
import { useDraft } from "../hooks/useDraft";
import { Button } from "./ui/button";
import { PopoverContent } from "./ui/popover";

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

// Slash must begin a token; URLs and ./paths do not open the menu. A second
// slash closes it, leaving absolute paths and literal text untouched.
export function slashToken(value: string, caret: number) {
  if (caret < 0 || caret > value.length) return null;
  const match = /(?:^|\s)\/([\p{L}\p{N}_.:-]*)$/u.exec(value.slice(0, caret));
  return match ? { start: caret - match[1].length - 1, end: caret, query: match[1] } : null;
}
export function useSkillPicker({ value, onChange, context, onSelect, textarea, disabled }: {
  value: string; onChange: (text: string) => void; context?: SkillContext;
  onSelect?: (skills: SkillSelection[]) => void; textarea: RefObject<HTMLTextAreaElement | null>; disabled?: boolean;
}) {
  const id = useId();
  const [caret, setCaret] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const contextKey = JSON.stringify(context);
  const token = slashToken(value, caret);
  const open = !!context && !!onSelect && !!token && !dismissed && !disabled;
  const skillsQuery = useQuery({ ...skillsQueryOptions(context), enabled: open });
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = textarea.current;
    // A repository can finish loading after the user has already typed `/`.
    // Keep the focused caret while switching discovery to the new context.
    setCaret(el && document.activeElement === el && el.selectionStart === el.selectionEnd ? el.selectionStart : -1);
    setDismissed(false);
  }, [contextKey]);
  const catalog = skillsQuery.data?.skills ?? [];
  const loading = open && skillsQuery.isPending && skillsQuery.isFetching;
  const error = skillsQuery.error && !skillsQuery.data
    ? skillsQuery.error instanceof Error ? skillsQuery.error.message : "Could not load skills."
    : "";
  const warning = skillsQuery.data?.warning ?? "";
  const query = token?.query.toLocaleLowerCase() ?? "";
  const matches = catalog.filter(s => `${s.name} ${s.description} ${s.source}`.toLocaleLowerCase().includes(query));
  useEffect(() => setActive(0), [query, catalog]);
  const selected = Math.min(active, Math.max(0, matches.length - 1));
  function pick(skill: AvailableSkill) {
    if (!token) return;
    const { description: _, ...ref } = skill;
    onSelect?.([ref]);
    onChange(value.slice(0, token.start) + value.slice(token.end));
    setDismissed(true);
    requestAnimationFrame(() => { textarea.current?.focus(); textarea.current?.setSelectionRange(token.start, token.start); });
  }
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open) return false;
    if (event.key === "Escape") { event.preventDefault(); setDismissed(true); return true; }
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault(); setActive(i => nextOption(i, matches.length, event.key === "ArrowDown" ? 1 : -1)); return true;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      event.preventDefault(); if (!event.repeat && matches[selected] && !loading) pick(matches[selected]); return true;
    }
    return false;
  }
  return { id, open, matches, loading, error, warning, selected, pick, keyDown,
    close: () => setDismissed(true), retry: () => { void skillsQuery.refetch(); },
    cursor: (el: HTMLTextAreaElement, changed = false) => { setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : -1); if (changed) setDismissed(false); },
    trigger: () => {
      const el = textarea.current, start = el?.selectionStart ?? value.length, end = el?.selectionEnd ?? start;
      const prefix = start > 0 && !/\s/.test(value[start - 1]) ? " /" : "/";
      onChange(value.slice(0, start) + prefix + value.slice(end));
      setCaret(start + prefix.length); setDismissed(false);
      requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + prefix.length, start + prefix.length); });
    },
  };
}
export function SkillMenu({ picker, textarea }: { picker: ReturnType<typeof useSkillPicker>; textarea: RefObject<HTMLTextAreaElement | null> }) {
  const activeId = picker.matches.length ? `${picker.id}-${picker.selected}` : undefined;
  return <PopoverContent side="top" align="start" className="w-[min(26rem,calc(100vw-2rem))] gap-1 p-1" aria-label="Skills"
    onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
    onInteractOutside={e => { if (e.target === textarea.current) e.preventDefault(); }}>
    <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground"><span>Skills</span><span>Type / to search</span></div>
    {picker.loading ? <Feedback state="pending" className="block p-2">Loading skills…</Feedback>
      : picker.error ? <div className="p-2"><Feedback state="error">{picker.error}</Feedback>
        <Button type="button" variant="ghost" onMouseDown={event => event.preventDefault()} onClick={picker.retry}>Try again</Button></div>
      : picker.matches.length === 0 ? <Feedback state="notice" className="block p-2">No matching skills in this environment.</Feedback>
      : <OptionList label="Available skills" id={picker.id} activeId={activeId}
        className="native-scrollbar max-h-[min(16rem,35dvh)] overflow-y-auto overscroll-contain">
        {picker.matches.map((skill, index) => <OptionItem key={skill.id} id={`${picker.id}-${index}`} suggestion
          selected={picker.selected === index} start={<SkillIcon skill={skill} />} label={skill.name} labelLines={1}
          description={`${skill.source} · ${skill.description}`} descriptionLines={1}
          title={`${skill.name}\n${skill.source} · ${skill.description}`} onSelect={() => picker.pick(skill)} />)}
      </OptionList>}
    {picker.warning && <p role="status" className="p-2 text-xs text-muted-foreground">{picker.warning}</p>}
  </PopoverContent>;
}
export function SkillTrigger({ onClick, disabled, open }: { onClick: () => void; disabled?: boolean; open: boolean }) {
  return <Button type="button" variant="ghost" size="icon-lg" aria-label="Choose a skill" title="Skills (/)"
    aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={onClick}>
    <Square aria-hidden><line x1="10" y1="17" x2="14" y2="7" /></Square>
  </Button>;
}
