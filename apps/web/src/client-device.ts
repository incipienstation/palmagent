import type { ClientDevice } from "@palmagent/shared/telemetry";

export function clientDevice(): ClientDevice {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const os = ipad || /iPhone|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android"
    : /CrOS/.test(ua) ? "chromeos" : /Windows/.test(ua) ? "windows" : /Macintosh/.test(ua) ? "macos"
    : /Linux/.test(ua) ? "linux" : "other";
  const device = ipad || (os === "android" && !/Mobile/.test(ua)) ? "tablet"
    : os === "android" || os === "ios" ? "phone" : os === "other" ? "other" : "desktop";
  const { browser, browserMajor } = browserVersion(ua);
  const width = window.innerWidth;
  return { device, os, browser, browserMajor, viewport: width < 640 ? "under-640" : width < 1024 ? "640-1023" : "1024-plus" };
}

const browserTokens: [ClientDevice["browser"], RegExp][] = [
  ["edge", /Edg(?:e|A|iOS)?\/(\d+)/],
  ["samsung", /SamsungBrowser\/(\d+)/],
  ["opera", /(?:OPR|OPiOS)\/(\d+)/],
  ["firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["chrome", /(?:Chrome|CriOS)\/(\d+)/],
  ["safari", /Version\/(\d+).*Safari\//],
];

function browserVersion(ua: string): Pick<ClientDevice, "browser" | "browserMajor"> {
  for (const [browser, token] of browserTokens) {
    const match = token.exec(ua);
    if (match) {
      const major = Number(match[1]);
      return { browser, browserMajor: major >= 1 && major <= 999 ? major : "unknown" };
    }
  }
  return { browser: "other", browserMajor: "unknown" };
}
