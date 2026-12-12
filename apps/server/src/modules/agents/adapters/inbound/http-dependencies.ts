import type { HttpRuntime } from "../../../../platform/http/types.js";
import type { AgentInstallations } from "../../application/ports/inbound/agent-installations.js";
import type { SessionAccess } from "../../../../platform/http/types.js";
import type { AgentKind, AccountLimits, VoiceContext, VoiceConnection, VoiceClientTimings } from "@palmagent/shared";
export interface HttpDependencies extends HttpRuntime {
 pinky?: { service: Pick<HttpDependencies["service"], "startVoice"> };
 agentInstallations?: Pick<AgentInstallations, "list" | "update" | "observe">;
 auth: SessionAccess;
 service: {
  readonly updating: boolean;
  providerHome(agent: AgentKind): string;
  providerAccountLimits(agent: AgentKind): Promise<AccountLimits>;
  observeProviderAccountLimits(agent: AgentKind, listener: () => void): () => void;
  startVoice(context: VoiceContext, sdp: string, signal?: AbortSignal): Promise<VoiceConnection>;
  touchVoice(id: string): void;
  stopVoice(id: string, timings?: VoiceClientTimings): void;
 };
}
