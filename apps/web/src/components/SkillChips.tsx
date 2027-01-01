import type { SkillSelection } from "@palmagent/shared";
import { BookOpen, X } from "lucide-react";
import { IconButton } from "@/shared/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/shared/ui/button-group";
import { Badge } from "@/shared/ui/badge";
import palmIcon from "../assets/palm.svg?inline";

export function SkillIcon({ skill }: { skill: SkillSelection }) {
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
          <IconButton variant="outline" size="sm" disabled={disabled}
            aria-label={`Remove ${skill.name} skill`} onClick={onRemove}>
            <X aria-hidden />
          </IconButton>
        </ButtonGroup>
      ) : (
        <Badge key={skill.id} variant="outline" className="max-w-full" title={title}>{label}</Badge>
      );
    })}
  </div>;
}
