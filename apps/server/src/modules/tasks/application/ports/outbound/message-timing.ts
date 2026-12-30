/** The queue owns cancellation; composition supplies the clock and scheduler. */
export interface MessageTiming {
  now(): number;
  after(delayMs: number, callback: () => void): () => void;
}
