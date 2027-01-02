import type { PinkyResult } from "@palmagent/shared";

export const reportLimit = 16_000;

export const reportInstructions = [
  "Return ONLY one JSON object in your final answer, without a code fence, under 16000 characters. Use this shape, including empty arrays:",
  JSON.stringify({ pinkyReport: 2, status: "completed", result: "...", unfinished: [],
    warnings: [], rollback: [], links: [], details: [] }),
  "Set status to completed, incomplete or failed for the user's actual task. Write the concise verified result or blocker in result.",
  "Report the outcome only. Pinky displays confirmed answers from its own records. Do not quote, list or summarize the user's answers in any field.",
  "Each array holds strings. Put unfinished work in unfinished, deployment and other warnings in warnings, exact rollback steps in rollback, and Markdown result links and images in links.",
  "Only details may be omitted from chat. Use it for optional, independent background paragraphs. Keep every essential fact in the other fields. Use self-contained Markdown.",
].join("\n");

// Count decoded keys before trusting JSON.parse's last-key-wins object.
// Invalid array items can themselves be objects, so track each scope.
function duplicates(raw: string) {
  const scopes: Set<string>[] = [];
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === "{") scopes.push(new Set());
    else if (token === "}") scopes.pop();
    else if (token.endsWith(":")) {
      const key = JSON.parse(token.slice(0, -1));
      const keys = scopes.at(-1)!;
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}

export function looksStructured(text: string) {
  return /^\s*(?:[{\[]|~~~|\x60{3})/.test(text) || /"pinkyReport"\s*:/.test(text);
}

function paragraph(text: unknown): text is string {
  return typeof text === "string" && !!text.trim() && !/[\0\uD800-\uDFFF]/u.test(text) &&
    !/"pinkyReport"\s*:/.test(text);
}

export function readReport(jobId: string, raw: string, ko: boolean, execution: PinkyResult["execution"], allowText = false): PinkyResult {
  const notice = ko ? "보고 내용을 검증하지 못해 결과를 확정할 수 없어요." : "The report could not be verified. The outcome is unconfirmed.";
  const report: PinkyResult = {
    jobId, execution, delivery: "pending", outcome: "unconfirmed", quality: "invalid", version: null,
    issues: [], result: "", unfinished: [], warnings: [], rollback: [], links: [], details: [],
    required: notice, original: notice, essentials: notice, legacy: false,
  };
  function reject(reason: string, message = notice) {
    report.issues.push(reason);
    report.required = report.original = report.essentials = message;
    return report;
  }
  if (execution !== "succeeded") {
    report.quality = "missing";
    if (execution === "declined") {
      report.outcome = "failed";
      return reject("declined", ko ? "승인되지 않아 작업을 시작하지 않았어요." : "The user declined. Work did not start.");
    }
    // Execution evidence takes precedence over a worker's own status.
    // Retain independently validated fields even when the run was lost.
    const checked = readReport(jobId, raw, ko, "succeeded");
    const message = execution === "failed"
      ? (ko ? "워커 실행에 실패해 결과를 확인하지 못했어요." : "Worker execution failed. The outcome is unconfirmed.")
      : notice;
    if (checked.quality === "missing" || checked.quality === "invalid")
      return { ...reject("execution", message), quality: checked.quality, version: checked.version, issues: ["execution", ...checked.issues] };
    return { ...checked, execution, outcome: "unconfirmed", issues: ["execution", ...checked.issues],
      required: message + "\n\n" + checked.required, original: message + "\n\n" + checked.original,
      essentials: message + "\n\n" + checked.essentials };
  }
  if (raw.length > reportLimit) return reject("truncated", ko ? "보고서가 길이 제한을 초과해 결과를 확정할 수 없어요." : "The report exceeded the capture limit. The outcome is unconfirmed.");
  if (!raw.trim()) {
    report.quality = "missing";
    return reject("missing");
  }
  if (allowText && !looksStructured(raw) && paragraph(raw)) {
    report.quality = "legacy";
    report.legacy = true;
    report.outcome = "completed";
    report.original = report.required = report.result = raw;
    report.essentials = "";
    return report;
  }
  let data: Record<string, unknown>;
  try { data = JSON.parse(raw); }
  catch { return reject(looksStructured(raw) ? "syntax" : "text"); }
  if (!data || typeof data !== "object" || Array.isArray(data)) return reject("shape");
  if (duplicates(raw)) return reject("duplicate");
  if (typeof data.pinkyReport === "number" && Number.isSafeInteger(data.pinkyReport)) report.version = data.pinkyReport;
  if (report.version !== 1 && report.version !== 2) return reject("version");
  report.legacy = report.version === 1 || Object.hasOwn(data, "choices");
  let damaged = false;
  function issue(path: string, required = true) {
    report.issues.push(path);
    if (required) damaged = true;
  }
  const sections = ["unfinished", "warnings", "rollback", "links", "details"] as const;
  const known = new Set(["pinkyReport", "status", "result", "choices", ...sections]);
  if (Object.keys(data).some(key => !known.has(key))) issue("unknown-field");
  if (paragraph(data.result)) report.result = data.result;
  else issue("result");
  const status = data.status;
  if (status === "completed" || status === "failed" || status === "incomplete") report.outcome = status;
  else issue("status");
  for (const name of sections) {
    const value = data[name];
    if (!Array.isArray(value)) { issue(name, name !== "details"); continue; }
    value.forEach((item, index) => {
      if (paragraph(item)) report[name].push(item);
      else issue(name + "[" + index + "]", name !== "details");
    });
  }
  if (damaged) report.outcome = "unconfirmed";
  else if (report.outcome === "completed" && report.unfinished.length) {
    report.outcome = "incomplete";
    issue("status-conflict", false);
  }
  report.quality = damaged ? "partial" : report.issues.length ? "repaired" : "valid";
  const heading = damaged ? notice : report.outcome === "failed" ? (ko ? "**실패**" : "**Failed**")
    : report.outcome === "incomplete" ? (ko ? "**미완료**" : "**Incomplete**") : "";
  const blocks: string[] = [];
  function section(title: string, items: string[]) {
    if (items.length) blocks.push("**" + title + "**", ...items);
  }
  section(ko ? "남은 작업" : "Unfinished work", report.unfinished);
  section(ko ? "주의 사항" : "Warnings", report.warnings);
  section(ko ? "롤백" : "Rollback", report.rollback);
  section(ko ? "결과 링크" : "Results", report.links);
  report.required = [heading, report.result, ...blocks].filter(Boolean).join("\n\n");
  report.original = [report.required, ...report.details].join("\n\n");
  report.essentials = [heading, ...blocks].filter(Boolean).join("\n\n");
  return report;
}

// The Brain selects optional paragraphs. It has no slot for rewriting a fact,
// adding a destination, or overriding the outcome, even on journal replay.
export function selectDetails(report: PinkyResult, message: string) {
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
