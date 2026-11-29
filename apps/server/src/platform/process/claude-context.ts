/** A single Claude Messages API response, shared by the SDK and native transcript. */
export function claudeMessageTokens(usage?: {
  input_tokens?: number; output_tokens?: number;
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null;
}): number | undefined {
  if (!usage) return;
  const counts = [usage.input_tokens, usage.output_tokens, usage.cache_read_input_tokens ?? 0, usage.cache_creation_input_tokens ?? 0];
  let total = 0;
  for (const count of counts) {
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return;
    total += count;
  }
  return Number.isSafeInteger(total) ? total : undefined;
}
