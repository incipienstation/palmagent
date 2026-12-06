// Early Pinky threads appended this exact task index to their initial dispatch.
const marker = "\n\nRecent tasks in the selected Space (reference data):\n";

export function legacyPinkyCaption(text: string): string {
  const offset = text.lastIndexOf(marker);
  if (offset < 1) return text;
  const suffix = text.slice(offset + marker.length);
  try {
    const rows: unknown = JSON.parse(suffix);
    if (Array.isArray(rows) && rows.length > 0 && rows.length <= 6 && rows.every(row =>
      row && Object.keys(row).join(",") === "title,status,task" && typeof row.title === "string" && row.title.length <= 160
      && typeof row.status === "string" && typeof row.task === "string" && /^\/#\/task\/[^/\s]+$/.test(row.task))
      && JSON.stringify(rows) === suffix) return text.slice(0, offset);
  } catch { /* User-authored text may contain the same heading. */ }
  return text;
}
