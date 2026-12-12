// Keep only a coarse display label. User agents are hints, never identity.
export function deviceLabel(agent = ""): string {
  const os = /Android/.test(agent) ? "Android" : /iPhone|iPod/.test(agent) ? "iPhone"
    : /iPad|Macintosh.*Mobile/.test(agent) ? "iPad" : /Windows/.test(agent) ? "Windows"
    : /Macintosh/.test(agent) ? "macOS" : /CrOS/.test(agent) ? "ChromeOS"
    : /Linux/.test(agent) ? "Linux" : undefined;
  const browser = /Edg(e|A|iOS)?\//.test(agent) ? "Edge" : /SamsungBrowser\//.test(agent) ? "Samsung Internet"
    : /OPR\//.test(agent) ? "Opera" : /Firefox\/|FxiOS\//.test(agent) ? "Firefox"
    : /Chrome\/|CriOS\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : undefined;
  return [os, browser].filter(Boolean).join(" · ") || "Unknown device";
}
