/** Portable entropy and content identity contract supplied by the runtime. */
export interface IdentifierGenerator {
  next(prefix: string): string;
  uuid(): string;
  /** Hash consecutive UTF-8 chunks without joining large payloads. */
  digest(value: string, ...rest: string[]): string;
}
