import type { AgentEvent, ContextUsage } from "@palmagent/shared";

/** Project current readings, including the usage format retained in Codex history. */
export function projectContextUsage(previous: ContextUsage | undefined, event: AgentEvent): ContextUsage | undefined {
  if (event.kind !== "status") return previous;
  const p = event.payload as { subtype?: string; usedTokens?: unknown; windowTokens?: unknown; usage?: { last?: { totalTokens?: unknown }; modelContextWindow?: unknown } };
  if (["compaction_requested", "context_compaction_started", "compact_boundary"].includes(p?.subtype ?? "")) {
    return previous ? { ...previous, stale: true } : undefined;
  }
  const codexUsage = event.agent === "codex" && p?.subtype === "usage";
  if (!codexUsage && p?.subtype !== "context_usage") return previous;
  const used = codexUsage ? p.usage?.last?.totalTokens : p.usedTokens;
  if (typeof used !== "number" || !Number.isSafeInteger(used) || used < 0) return previous ? { ...previous, stale: true } : undefined;
  const window = codexUsage ? p.usage?.modelContextWindow : p.windowTokens;
  return { usedTokens: used, windowTokens: typeof window === "number" && Number.isSafeInteger(window) && window > 0 ? window : null, updatedAt: event.ts };
}
