import type { PinkyMemoryState, PinkyNote } from "@palmagent/shared";

export interface MemoryChange {
  receipt: string;
  at: number;
  source: "chat" | "worker";
  replace: number[];
  note: PinkyNote | null;
}

export interface MemoryBook {
  read(): PinkyMemoryState;
  apply(change: MemoryChange): string;
}
