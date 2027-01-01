import { z } from "zod";

// Interactive workers do not share a provider-specific output schema. Validate
// their final message here, before interpreting any of it as a shorter report.
const paragraph = z.string().refine(text => !!text.trim() && !/[\0\uD800-\uDFFF]/u.test(text));
const sections = z.array(paragraph);
const schema = z.strictObject({
  pinkyReport: z.literal(1),
  status: z.enum(["completed", "incomplete", "failed"]),
  result: paragraph,
  choices: sections,
  unfinished: sections,
  warnings: sections,
  rollback: sections,
  links: sections,
  details: sections,
});
type Report = z.infer<typeof schema>;

export const reportInstructions = [
  "Return ONLY one JSON object in your final answer, without a code fence, under 16000 characters. Use this shape, including empty arrays:",
  JSON.stringify({ pinkyReport: 1, status: "completed", result: "...", choices: [], unfinished: [],
    warnings: [], rollback: [], links: [], details: [] } satisfies Report),
  "Set status to completed, incomplete or failed for the user's actual task. Write the concise verified result or blocker in result.",
  "Each array holds strings. Include user choices and confirmation codes verbatim in choices, unfinished work in unfinished, deployment and other warnings in warnings, exact rollback steps in rollback, and Markdown result links and images in links.",
  "Only details may be omitted from chat. Use it for optional, independent background paragraphs. Keep every essential fact in the other fields. Use self-contained Markdown.",
].join("\n");

function literal(value: string) {
  // Answers and malformed envelopes are data, never links or attachment grants.
  const length = (value.match(/`+/g) ?? []).reduce((size, run) => Math.max(size, run.length + 1), 3);
  const fence = "`".repeat(length);
  return [fence, value, fence].join("\n");
}

export function confirmedChoices(selected: string[], reported: readonly string[], ko: boolean) {
  const missing = selected.filter(value => !reported.includes(value));
  return missing.length ? (ko ? "**선택값**" : "**Selections**") + "\n\n" + literal(missing.join("\n")) + "\n\n" : "";
}

export function readReport(raw: string, ko: boolean) {
  if (!raw.trimStart().startsWith("{")) return;
  try {
    const data = schema.parse(JSON.parse(raw));
    // JSON.parse alone accepts repeated keys and silently discards earlier
    // values. This flat format contains no objects inside its arrays.
    const strings = raw.match(/"(?:[^"\\]|\\.)*"\s*:?/g);
    if (strings?.filter(token => token.endsWith(":")).length !== Object.keys(data).length) return;
    const status = data.status === "completed" && data.unfinished.length ? "incomplete" : data.status;
    const blocks = [status === "failed" ? (ko ? "**실패**" : "**Failed**")
      : status === "incomplete" ? (ko ? "**미완료**" : "**Incomplete**") : "", data.result];
    function section(title: string, items: string[]) {
      if (items.length) blocks.push("**" + title + "**", ...items);
    }
    section(ko ? "선택값" : "Selections", data.choices.length ? [literal(data.choices.join("\n"))] : []);
    section(ko ? "남은 작업" : "Unfinished work", data.unfinished);
    section(ko ? "주의 사항" : "Warnings", data.warnings);
    section(ko ? "롤백" : "Rollback", data.rollback);
    section(ko ? "결과 링크" : "Results", data.links);
    const required = blocks.filter(Boolean).join("\n\n");
    const original = [required, ...data.details].join("\n\n");
    return { status, required, original, choices: data.choices, details: data.details };
  } catch { return; }
}

export function unreadableReport(raw: string, ko: boolean, truncated: boolean) {
  const notice = truncated
    ? (ko ? "보고 내용이 길어 일부만 수신했어요." : "The report exceeded the capture limit. Only part was retained.")
    : (ko ? "보고 형식을 확인하지 못했어요." : "The report format could not be verified.");
  return notice + "\n\n" + literal(raw);
}

// The Brain selects optional paragraphs. It has no slot for rewriting a fact,
// adding a destination, or overriding the outcome, even on journal replay.
export function selectDetails(report: NonNullable<ReturnType<typeof readReport>>, message: string) {
  let indexes: unknown;
  try { indexes = JSON.parse(message); }
  catch { return report.original; }
  if (!Array.isArray(indexes) || indexes.some(i => !Number.isSafeInteger(i) || i < 0 || i >= report.details.length))
    return report.original;
  const keep = new Set(indexes);
  // Preserve Markdown links, images, references and bare URLs even if the
  // worker placed them in optional background. Keep references together.
  if (report.details.some(text => /\]|:\/\/|www\.|<|\bmailto:/i.test(text))) return report.original;
  return [report.required, ...report.details.filter((_, i) => keep.has(i))].join("\n\n");
}
