import type { AgentEvent } from "@palmagent/shared";
import type { EventRow } from "../../../domain/models.js";

export interface DisplayChange {
  key: number; start: number; end: number; revision: number; body: string | null; wire: string | null;
}
export interface BatchProjection {
  boundary?: number;
  context?: { body: string | null };
  prs?: { evidence: string; body: string; first?: string; updatedAt?: number };
}
export interface AssignedEvent { id: number; seq: number }
export interface ImportMarker { length: number | null; hash: string | null }
export interface ImportChange {
  source: string; previous?: ImportMarker; next: ImportMarker;
  // UTF-16 offsets match the cumulative provider snapshot and JavaScript slice.
  fragment?: { start: number; end: number };
}
export interface SessionImport { control?: string; changes: ImportChange[] }

export interface TurnTicket { taskId: string; generation: number }

export interface ProviderLine {
  text?: { ticket: TurnTicket; first: number };
  independent: boolean; sessionId?: string; subtype?: string; requestId?: string; messageId?: string;
}

export interface TaskEventBatches {
  append(taskId: string, events: AgentEvent[], rawSeq: number | undefined,
    metadata: BatchProjection, session?: SessionImport, provider?: ProviderLine): EventRow[];
}
