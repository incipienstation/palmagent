export function imageSource(value: string): string {
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return "";
  // Sandbox links may name local artifacts. Keep absolute paths only; the task
  // image endpoint still checks existence and containment in the working directory.
  if (/^sandbox:/i.test(value)) return /^sandbox:\/(?!\/)/i.test(value) ? value.slice(8) : "";
  if (/^data:/i.test(value)) {
    return value.length <= 7_000_000 && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value) ? value : "";
  }
  if (/^https?:\/\//i.test(value) || value.startsWith("//")) {
    try {
      const url = new URL(value, "https://example.invalid");
      return !url.username && !url.password ? value : "";
    } catch { return ""; }
  }
  if (/^file:/i.test(value)) {
    try {
      const url = new URL(value);
      return !url.host || url.host === "localhost" ? value : "";
    } catch { return ""; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return "";
  return value;
}

export function isLocalImageLink(value: string): boolean {
  const safe = imageSource(value);
  if (!safe || /^(?:https?:\/\/|\/\/|data:)/i.test(safe)) return false;
  try { return /\.(?:png|jpe?g|gif|webp)$/i.test(decodeURIComponent(/^file:/i.test(safe) ? new URL(safe).pathname : safe)); }
  catch { return false; }
}

export function localImagePath(safe: string): string | undefined {
  try { return decodeURIComponent(/^file:/i.test(safe) ? new URL(safe).pathname : safe); }
  catch { return undefined; }
}

// Only explicit sandbox exports opt into rendering. Ordinary file and line
// references still open the source viewer.
export function sandboxHtmlPath(href: string): string | undefined {
  if (!/^sandbox:\/(?!\/)/i.test(href) || /[?#]/.test(href)) return;
  try {
    const path = decodeURIComponent(href.slice(8));
    if (/\.html?$/i.test(path) && !/[\\\u0000-\u001f\u007f]/.test(path)) return path;
  } catch { /* Invalid URL encoding. */ }
}
// Preserve ordinary web URLs, app routes, query links and document fragments.
// Only explicit local paths or filenames get a task-file viewer.
export function taskFileLink(href: string) {
  let local = href;
  if (/^sandbox:\/(?!\/)/i.test(local)) local = local.slice(8);
  if (/^file:\/\//i.test(local)) {
    try {
      const url = new URL(local);
      if ((url.host && url.host !== "localhost") || url.search) return;
      local = url.pathname + url.hash;
    } catch { return; }
  }
  if (!local || /[?\\\u0000-\u001f\u007f]/.test(local) || /^(?:\/\/|\/api(?:\/|$)|\/assets\/)/.test(local)) return;
  const suffix = /(?::([1-9]\d*)(?::[1-9]\d*)?|#L([1-9]\d*))$/.exec(local);
  const rawPath = suffix ? local.slice(0, suffix.index) : local;
  if (!rawPath || rawPath.includes("#") || rawPath.endsWith("/") || /^[a-z][a-z\d+.\-]*:/i.test(rawPath)) return;
  // A URL scheme followed by a number can resemble a bare filename and line.
  if (suffix?.[1] && /^[a-z][a-z\d+-]*$/i.test(rawPath) && rawPath === rawPath.toLowerCase()) return;
  try {
    const path = decodeURIComponent(rawPath);
    if (/[\\\u0000-\u001f\u007f]/.test(path)) return;
    const line = suffix ? Number(suffix[1] ?? suffix[2]) : undefined;
    // Prefix unqualified names so even a filename with a line suffix cannot
    // become a browser URL scheme when rendered without task context.
    const href = local.startsWith("/") ? local : "./" + local;
    return { path, line, href };
  } catch { return; }
}
