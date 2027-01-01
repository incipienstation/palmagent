import { z } from "zod";
import { literal } from "../../domain/worker-result.js";

// Interactive workers do not share a provider-specific output schema. Validate
// their final message here, before interpreting any of it as a shorter report.
const paragraph = z.string().refine(text => !!text.trim() && !/[\0\uD800-\uDFFF]/u.test(text));
const sections = z.array(paragraph);
const schema = z.strictObject({
  pinkyReport: z.literal(2),
  status: z.enum(["completed", "incomplete", "failed"]),
  result: paragraph,
  unfinished: sections,
  warnings: sections,
  rollback: sections,
  links: sections,
  details: sections,
});
type Report = z.infer<typeof schema>;

export const reportInstructions = [
  "Return ONLY one JSON object in your final answer, without a code fence, under 16000 characters. Use this shape, including empty arrays:",
  JSON.stringify({ pinkyReport: 2, status: "completed", result: "...", unfinished: [],
    warnings: [], rollback: [], links: [], details: [] } satisfies Report),
  "Set status to completed, incomplete or failed for the user's actual task. Write the concise verified result or blocker in result.",
  "Report the outcome only. Pinky displays confirmed answers from its own records. Do not quote, list or summarize the user's answers in any field.",
  "Each array holds strings. Put unfinished work in unfinished, deployment and other warnings in warnings, exact rollback steps in rollback, and Markdown result links and images in links.",
  "Only details may be omitted from chat. Use it for optional, independent background paragraphs. Keep every essential fact in the other fields. Use self-contained Markdown.",
].join("\n");

export function readReport(raw: string, ko: boolean) {
  if (!raw.trimStart().startsWith("{")) return;
  try {
    const envelope = JSON.parse(raw);
    // JSON.parse alone accepts repeated keys and silently discards earlier
    // values. This flat format contains no objects inside its arrays.
    const strings = raw.match(/"(?:[^"\\]|\\.)*"\s*:?/g);
    if (strings?.filter(token => token.endsWith(":")).length !== Object.keys(envelope).length) return;
    // A retained worker may still use v1. Discard the retired field before
    // building any projection, including the original report and Activity.
    const legacy = envelope.pinkyReport === 1 || Object.hasOwn(envelope, "choices");
    delete envelope.choices;
    if (envelope.pinkyReport === 1) envelope.pinkyReport = 2;
    const data = schema.parse(envelope);
    const status = data.status === "completed" && data.unfinished.length ? "incomplete" : data.status;
    const heading = status === "failed" ? (ko ? "**실패**" : "**Failed**")
      : status === "incomplete" ? (ko ? "**미완료**" : "**Incomplete**") : "";
    const blocks: string[] = [];
    function section(title: string, items: string[]) {
      if (items.length) blocks.push("**" + title + "**", ...items);
    }
    section(ko ? "남은 작업" : "Unfinished work", data.unfinished);
    section(ko ? "주의 사항" : "Warnings", data.warnings);
    section(ko ? "롤백" : "Rollback", data.rollback);
    section(ko ? "결과 링크" : "Results", data.links);
    const required = [heading, data.result, ...blocks].filter(Boolean).join("\n\n");
    const original = [required, ...data.details].join("\n\n");
    const essentials = [heading, ...blocks].filter(Boolean).join("\n\n");
    return { status, required, original, details: data.details, legacy, essentials };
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
