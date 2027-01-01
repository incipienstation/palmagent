interface Receipt {
  eventId: number;
  questionId: string;
  question: string;
  answer: string;
  selected: readonly string[];
}

// Pinky records responses in chat sequence order. A prompt is identified by
// job:executionSequence, even when the provider reuses a question or option.
export function confirmedChoices(jobId: string, receipts: readonly Receipt[]) {
  const seen = new Set<number>();
  const answers = receipts.filter(({ eventId, questionId }) => {
    const separator = questionId.lastIndexOf(":");
    if (separator < 0 || questionId.slice(0, separator) !== jobId || seen.has(eventId)) return false;
    seen.add(eventId);
    return true;
  });
  return { answers, selected: answers.flatMap(answer => answer.selected) };
}

// Answers and malformed envelopes are data, never links or attachment grants.
export function literal(value: string) {
  const length = (value.match(/`+/g) ?? []).reduce((size, run) => Math.max(size, run.length + 1), 3);
  const fence = "`".repeat(length);
  return [fence, value, fence].join("\n");
}

export function renderSelections(selected: readonly string[], heading: string) {
  return selected.length ? "**" + heading + "**\n\n" + literal(selected.join("\n")) + "\n\n" : "";
}
