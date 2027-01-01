import { usePinkyLanguage } from "../pinky-language";
import { useState } from "react";
import { cn } from "@/shared/lib/utils";
import { AGENT_NAMES, taskAccount, type AgentKind, type TaskAccount, type TaskAccounts } from "@palmagent/shared";
import { ChevronDown } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ComposerMenu, useComposerMenu } from "@/design-system/product/ComposerMenu";
import { Picker } from "@/shared/ui/patterns/Picker";
import { OptionItem, OptionList } from "@/shared/ui/patterns/OptionList";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { AgentPicker } from "./AgentPicker";

export function TaskAccountPicker({ settings, agent, account, repoId, selectedId, disabled, onChoose }: {
  settings?: TaskAccounts; agent: AgentKind; account?: TaskAccount; repoId: string; selectedId?: string; disabled: boolean;
  onChoose(agent: AgentKind, id?: string): void;
}) {
  const korean = usePinkyLanguage() === "ko";
  const choose = korean ? "계정 선택" : "Choose account";
  const menu = useComposerMenu();
  const [open, setOpen] = useState(false);
  const options = settings?.accounts.filter(a => a.agent === agent && a.enabled && a.available) ?? [];
  const expectedId = selectedId ?? settings?.defaults[repoId]?.[agent];
  const missing = !account && expectedId && settings?.accounts.find(a => a.id === expectedId);
  const label = account?.name ?? (missing ? missing.name + (korean ? " (사용 불가)" : " unavailable") : settings ? options.length ? choose : (korean ? "계정 없음" : "No account") : (korean ? "불러오는 중…" : "Loading…"));
  const close = () => { setOpen(false); menu.setOpen(false); };
  const contents = <>
    <div className="grid gap-2 px-2 pb-2">
      <AgentPicker label={korean ? "코딩 도구" : "Coding tool"} agent={agent} onChange={next => {
        if (!settings) return;
        onChoose(next);
        if (taskAccount(settings, next, repoId)) close();
      }} />
      {missing && <p className="text-sm wrap-anywhere text-muted-foreground">{korean ? `${missing.name} 계정을 사용할 수 없어요. 다른 계정을 선택하거나 설정을 확인해 주세요.` : `${missing.name} is unavailable. Choose another account or check your settings.`}</p>}
    </div>
    {options.length ? <OptionList label={choose} selection={{ value: account?.id, onChange: (id: string) => { onChoose(agent, id); close(); } }}>
      {options.map(a => <OptionItem key={a.id} value={a.id} label={a.name} />)}
    </OptionList> : <Feedback state="notice" className="block px-2">
      {korean ? "사용 가능한 계정이 없어요. 설정에서 코딩 계정을 확인해 주세요." : "No available accounts. Check Coding accounts in Settings."}
    </Feedback>}
  </>;
  return <>
    <Picker title={choose} open={open} onOpenChange={setOpen} closeLabel={korean ? "닫기" : "Close"}
      trigger={<Button {...menu.trigger} variant="ghost" disabled={disabled || !settings} aria-label={`${choose}, ${AGENT_NAMES[agent]} · ${label}`} shape="pill" className="min-w-0 max-w-full shrink gap-1 bg-muted px-3 hover:bg-secondary @max-[21rem]/destination:h-auto @max-[21rem]/destination:min-h-(--pds-touch) @max-[18rem]/destination:px-2">
        <span className="truncate text-left">{AGENT_NAMES[agent]} <span aria-hidden="true" className="text-muted-foreground @max-[21rem]/destination:hidden">·</span>{" "}
          <span className={cn("@max-[21rem]/destination:block @max-[21rem]/destination:truncate @max-[21rem]/destination:text-xs", account ? "text-muted-foreground" : "text-primary")}>{label}</span>
        </span><ChevronDown data-icon="inline-end" />
      </Button>}>
      {contents}
    </Picker>
    <ComposerMenu menu={menu} label={choose}>{contents}</ComposerMenu>
  </>;
}
