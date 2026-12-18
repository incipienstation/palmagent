import { desktopQuery } from "@/design-system/screens/responsive";
import { useMemo, useSyncExternalStore } from "react";
import { navigationHash, subscribeNavigation } from "./navigation";
export { navigate, goBack, goBackTo } from "./navigation";

// Minimal hash router — no dependency, free back-button support. Routes:
//   #/                  mobile inbox or desktop composer
//   #/tasks             full task list
//   #/new               dispatch form
//   #/task/:id          task detail
//   #/routines          scheduled dispatch
//   #/usage             per-agent usage stats
//   #/enroll/:token     passkey enrollment (host-CLI-minted link)
export type Route =
  | { name: "inbox"; sessionSearch?: true }
  | { name: "pinky"; fresh?: true }
  | { name: "spaces"; all?: true }
  | { name: "space"; repoId: string }
  | { name: "terminals"; repoId?: string; taskId?: string }
  | { name: "new"; repoId?: string }
  | { name: "task"; id: string; pinky?: true }
  | { name: "routines" }
  | { name: "usage" }
  | { name: "github-setup"; token: string }
  | { name: "github-verified" | "github-failed" }
  | { name: "enroll"; token: string };

function parse(hash: string): Route {
  const path = hash.replace(/^#/, "") || "/";
  if (path === "/" && window.matchMedia(desktopQuery).matches) return { name: "new" };
  if (path === "/tasks/search") return { name: "inbox", sessionSearch: true };
  if (path === "/tasks") return { name: "inbox" };
  if (path === "/pinky/new") return { name: "pinky", fresh: true };
  const pinky = /^\/pinky\/([^/]+)$/.exec(path);
  if (pinky) return { name: "task", id: decodeURIComponent(pinky[1]), pinky: true };
  if (path === "/pinky") return { name: "pinky" };
  if (path === "/all-spaces") return { name: "spaces", all: true };
  if (path === "/spaces") return { name: "spaces" };
  const space = /^\/spaces\/(.+)$/.exec(path);
  if (space) return { name: "space", repoId: decodeURIComponent(space[1]) };
  const newTask = /^\/new\/space\/(.+)$/.exec(path);
  if (newTask) return { name: "new", repoId: decodeURIComponent(newTask[1]) };
  if (path === "/terminals") return { name: "terminals" };
  const terminalTask = /^\/terminals\/task\/(.+)$/.exec(path);
  if (terminalTask) return { name: "terminals", taskId: decodeURIComponent(terminalTask[1]) };
  const terminalRepo = /^\/terminals\/repo\/(.+)$/.exec(path);
  if (terminalRepo) return { name: "terminals", repoId: decodeURIComponent(terminalRepo[1]) };
  if (path === "/new") return { name: "new" };
  if (path === "/routines") return { name: "routines" };
  if (path === "/usage" || path === "/agents") return { name: "usage" };
  if (path === "/github-verified" || path === "/github-failed") return { name: path === "/github-verified" ? "github-verified" : "github-failed" };
  const setup = /^\/github-setup\/([A-Za-z0-9_-]{43})$/.exec(path);
  if (setup) return { name: "github-setup", token: setup[1] };
  const e = /^\/enroll\/(.+)$/.exec(path);
  if (e) return { name: "enroll", token: decodeURIComponent(e[1]) };
  const m = /^\/task\/(.+)$/.exec(path);
  if (m) return { name: "task", id: decodeURIComponent(m[1]) };
  return { name: "inbox" };
}

/** Recognize task links in chat without claiming links to another document. */
export function taskLinkHash(href: string | undefined): string | undefined {
  if (!href?.includes("#/task/")) return;
  try {
    const url = new URL(href, location.href);
    if (url.origin === location.origin && (url.pathname === "/" || url.pathname === location.pathname)
      && (!url.search || url.search === location.search) && url.hash.startsWith("#/task/")
      && parse(url.hash).name === "task") return url.hash;
  } catch { /* A malformed URL or task ID stays a browser link. */ }
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribeNavigation, navigationHash, () => "#/");
  // Choose the landing view on entry. Resizing must not tear down a draft or a filtered list.
  return useMemo(() => parse(hash), [hash]);
}
