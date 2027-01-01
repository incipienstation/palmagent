import type { AccountLimits, LimitWindow } from "@palmagent/shared";
import { Inline, Stack, Text } from "@/shared/ui/primitives/layout";
import { Progress } from "@/shared/ui/progress";

export function duration(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  if (hours < 24) return `${hours}h${rest ? ` ${rest}m` : ""}`;
  return `${Math.floor(hours / 24)}d${hours % 24 ? ` ${hours % 24}h` : ""}`;
}

function windowName(minutes: number | null, fallback: string): string {
  if (minutes === null || minutes <= 0) return fallback;
  if (minutes === 10080) return "Weekly";
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

export function windowState(limit: LimitWindow, now: number, stale: boolean) {
  const expired = limit.resetsAt !== null && limit.resetsAt <= now;
  const remaining = limit.usedPercent === null ? null : Math.max(0, 100 - limit.usedPercent);
  return { expired, remaining, low: !stale && !expired && remaining !== null && remaining <= 10 };
}

function WindowLine({ name, limit, now, stale }: { name: string; limit: LimitWindow; now: number; stale: boolean }) {
  const { expired, remaining, low } = windowState(limit, now, stale);
  const current = !stale && !expired && remaining !== null;
  return <Stack gap="related" className="wrap-anywhere">
    <Inline wrap justify="between" gap="related">
      <Text variant="control">{name}</Text>
      <Text variant="control" tabular tone={low ? "danger" : current ? "default" : "muted"}>
        {expired ? "Awaiting refresh" : remaining === null ? "Remaining unknown" : `${Number(remaining.toFixed(1))}% left`}
      </Text>
    </Inline>
    {current && <Progress aria-hidden value={remaining} low={low} className="h-1.5" />}
    {limit.resetsAt !== null && <Text variant="note" tone="muted" tabular title={new Date(limit.resetsAt).toLocaleString()}>
      {expired ? "Reset time passed" : `Resets in ${duration(limit.resetsAt - now)}`}
    </Text>}
  </Stack>;
}

type NamedWindow = { name: string; limit: LimitWindow };

interface LimitGroup {
  name?: string;
  windows: NamedWindow[];
  modelWindows?: NamedWindow[];
  supplement?: string;
}

export function accountLimitGroups(report: AccountLimits | null): LimitGroup[] {
  if (report?.state !== "ready") return [];
  if (report.agent === "claude") {
    const windows: NamedWindow[] = [];
    if (report.fiveHour) windows.push({ name: "5h", limit: report.fiveHour });
    if (report.sevenDay) windows.push({ name: "Weekly", limit: report.sevenDay });
    const extra = report.extraUsage;
    return [{
      windows,
      modelWindows: report.modelLimits.map(({ name, window }) => ({ name: `${name} · Weekly`, limit: window })),
      supplement: extra ? `Extra usage enabled${extra.usedPercent === null ? "" : ` · ${extra.usedPercent}% used`}` : undefined,
    }];
  }
  return report.buckets.map(({ name, primary, secondary, credits }) => {
    const windows: NamedWindow[] = [];
    if (primary) windows.push({ name: windowName(primary.windowMinutes, "Primary"), limit: primary });
    if (secondary) windows.push({ name: windowName(secondary.windowMinutes, "Secondary"), limit: secondary });
    let supplement: string | undefined;
    if (credits) {
      supplement = credits.unlimited ? "Unlimited credits" : credits.balance !== null ? `Credits: ${credits.balance}` : "Credits available";
    }
    return { name: report.buckets.length > 1 || name !== "Codex" ? name : undefined, windows, supplement };
  });
}

export function AccountLimitDetails({ report, now }: { report: AccountLimits; now: number }) {
  const stale = now - report.checkedAt > 360_000;
  if (report.state !== "ready") return <p className="text-sm text-muted-foreground">
    {report.state === "error" ? "Limits unavailable" : "Limits not reported"}
  </p>;
  return <div className="flex flex-col gap-4">
    {stale && <p className="text-sm text-muted-foreground">These limits are outdated. Reconnect to get a fresh report.</p>}
    {accountLimitGroups(report).map((group, index) => <div key={index} className="flex min-w-0 flex-col gap-3 wrap-anywhere">
      {group.name && <h3 className="text-sm font-medium break-words">{group.name}</h3>}
      {[...group.windows, ...(group.modelWindows ?? [])].map(({ name, limit }, i) =>
        <WindowLine key={i} name={name} limit={limit} now={now} stale={stale} />)}
      {group.supplement && <p className="text-xs">{group.supplement}</p>}
    </div>)}
  </div>;
}
