import { Pending } from "@/components/ui/spinner";
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction, type KeyboardEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Square, X } from "lucide-react";
import { SelectedSkillsSchema, type AvailableSkill, type SkillContext, type SkillSelection } from "@palmagent/shared";
import { skillsQueryOptions } from "../client-queries";
import { useDraft } from "../hooks/useDraft";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { ButtonGroup, ButtonGroupText } from "./ui/button-group";
import { Badge } from "./ui/badge";
import { PopoverContent } from "./ui/popover";
import palmIcon from "../assets/palm.svg?inline";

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

function SkillIcon({ skill }: { skill: SkillSelection }) {
  return skill.pluginId?.split("@")[0] === "palmagent"
    ? <span data-icon="inline-start" role="img" aria-label="Palmagent plugin" className="size-4 shrink-0 bg-primary"
        style={{ mask: `url("${palmIcon}") center / contain no-repeat` }} />
    : <BookOpen data-icon="inline-start" className="shrink-0" aria-hidden />;
}
export function SkillChips({ skills, onRemove, disabled }: { skills?: SkillSelection[]; onRemove?: () => void; disabled?: boolean }) {
  if (!skills?.length) return null;
  return <div role="group" aria-label="Selected skills" className="flex min-w-0 max-w-full flex-wrap gap-1">
    {skills.map(skill => {
      const title = `${skill.source} · ${skill.name}`;
      const label = <><SkillIcon skill={skill} /><span className="truncate">{skill.name}</span></>;
      return onRemove ? (
        <ButtonGroup key={skill.id} aria-label={skill.name} className="min-w-0 max-w-full">
          <ButtonGroupText className="min-w-0" title={title}>{label}</ButtonGroupText>
          <Button type="button" variant="outline" size="icon-sm" disabled={disabled}
            aria-label={`Remove ${skill.name} skill`} onClick={onRemove}>
            <X aria-hidden />
          </Button>
        </ButtonGroup>
      ) : (
        <Badge key={skill.id} variant="outline" className="max-w-full" title={title}>{label}</Badge>
      );
    })}
  </div>;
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
      event.preventDefault(); setActive(i => matches.length ? (i + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length : 0); return true;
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
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [picker.selected]);
  return <PopoverContent side="top" align="start" className="w-[min(26rem,calc(100vw-2rem))] p-1" aria-label="Skills"
    onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
    onInteractOutside={e => { if (e.target === textarea.current) e.preventDefault(); }}>
    <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground"><span>Skills</span><span>Type / to search</span></div>
    {picker.loading ? <p role="status" className="p-2 text-sm"><Pending>Loading skills…</Pending></p>
      : picker.error ? <div className="p-2"><p role="alert" className="text-sm text-destructive">{picker.error}</p><Button type="button" variant="ghost" onClick={picker.retry}>Try again</Button></div>
      : <ScrollArea className="max-h-[min(16rem,35dvh)]" viewportProps={{ ref: list, id: picker.id, role: "listbox", "aria-label": "Available skills" }}>
        {picker.matches.length === 0 && <p role="status" className="p-2 text-sm text-muted-foreground">No matching skills in this environment.</p>}
        {picker.matches.map((skill, index) => <Button key={skill.id} type="button" role="option" id={`${picker.id}-${index}`}
          aria-selected={picker.selected === index} tabIndex={-1} variant={picker.selected === index ? "selected" : "ghost"}
          className="h-auto min-h-12 w-full justify-start gap-2 rounded-[6px] px-2 py-1.5 text-left"
          title={`${skill.name}\n${skill.source} · ${skill.description}`}
          onMouseDown={e => e.preventDefault()} onClick={() => picker.pick(skill)}>
          <SkillIcon skill={skill} /><span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate">{skill.name}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">{skill.source} · {skill.description}</span>
          </span>
        </Button>)}
      </ScrollArea>}
    {picker.warning && <p role="status" className="p-2 text-xs text-muted-foreground">{picker.warning}</p>}
  </PopoverContent>;
}
export function SkillTrigger({ onClick, disabled, open }: { onClick: () => void; disabled?: boolean; open: boolean }) {
  return <Button type="button" variant="ghost" size="icon-lg" aria-label="Choose a skill" title="Skills (/)"
    aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={onClick}>
    <Square aria-hidden><line x1="10" y1="17" x2="14" y2="7" /></Square>
  </Button>;
}
