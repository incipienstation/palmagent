import { AGENT_KINDS, AGENT_NAMES, type AgentKind } from "@palmagent/shared";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";

export function AgentPicker({ label, agent, onChange }: { label: string; agent: AgentKind; onChange(agent: AgentKind): void }) {
  return <ToggleGroup type="single" aria-label={label} value={agent} onValueChange={value => {
    const next = AGENT_KINDS.find(item => item === value);
    if (next) onChange(next);
  }}>
    {AGENT_KINDS.map(a => <ToggleGroupItem key={a} value={a}>{AGENT_NAMES[a]}</ToggleGroupItem>)}
  </ToggleGroup>;
}
