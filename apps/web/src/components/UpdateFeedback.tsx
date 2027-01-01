import { UpdateFeedbackContext } from "./update-feedback-context";
import type { ReactNode } from "react";
import { retryServerReads, useServerRestart } from "../update-recovery";
import { Pending, usePendingIndicator } from "@/shared/ui/spinner";
import { UpdateStatus } from "@/design-system/product/ConnectionFeedback";
import { useRoute } from "../router";
import { Button } from "@/shared/ui/button";
import { useToastObstacle } from "@/shared/ui/interaction/useToastObstacle";
import { retryUpdate, usePwaUpdate, usePwaUpdateStage, type PwaUpdateStage } from "../pwa";

const stages: Record<PwaUpdateStage, string> = {
  checking: "Checking update…",
  downloading: "Downloading update…",
  ready: "Waiting to apply update…",
  saving: "Saving your changes…",
  applying: "Applying update…",
  paused: "Update paused",
};

export function UpdateFeedback({ children }: { children: ReactNode }) {
  const toastObstacle = useToastObstacle();
  const restarting = useServerRestart();
  const updating = usePwaUpdate();
  const stage = usePwaUpdateStage();
  const active = Boolean(restarting) || updating;
  const route = useRoute();
  const pinky = route.name === "pinky" || (route.name === "task" && route.pinky);
  const visible = usePendingIndicator(active && !pinky);
  const paused = updating && stage === "paused";
  const slow = !updating && restarting === "delayed";
  const label = updating ? stages[stage] : slow ? "Waiting for Palmagent to restart…" : "Updating Palmagent…";

  return <UpdateFeedbackContext.Provider value={active}>
    <div className="flex h-app flex-col">
      <div className="min-h-0 flex-1">{children}</div>
      {pinky ? active && <div ref={toastObstacle} role="status" aria-label="Palmagent update"
        className="flex shrink-0 items-center justify-center gap-3 bg-card px-4 pt-2 pb-[calc(8px+var(--safe-bottom))] text-xs text-muted-foreground">
        {paused ? <span>{label}</span> : <Pending>{label}</Pending>}
        {(paused || slow) && <Button variant="outline" size="sm" onClick={paused ? retryUpdate : retryServerReads}>Retry</Button>}
      </div> : (visible || paused || slow) && <div ref={toastObstacle} className="shrink-0 pb-(--safe-bottom)">
        <UpdateStatus label={label} waiting={updating && stage === "ready"}
          retry={paused ? retryUpdate : slow ? retryServerReads : undefined} />
      </div>}
    </div>
  </UpdateFeedbackContext.Provider>;
}
