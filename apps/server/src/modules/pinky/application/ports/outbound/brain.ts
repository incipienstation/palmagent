import type { BrainContext, Decision } from "../../../domain/decision.js";

/** One inference. Bind credentials and provider options when constructing the adapter. */
export interface Brain {
  think(context: BrainContext, signal: AbortSignal): Promise<Decision>;
}
