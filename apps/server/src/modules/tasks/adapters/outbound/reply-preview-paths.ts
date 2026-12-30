import { sandboxHtmlPath, imageSource, isLocalImageLink, localImagePath } from "@palmagent/shared";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";

export function replyImagePaths(text: string) {
  return replyPreviewPaths(text, "image");
}

// Resolve Markdown references and escaped destinations the same way as the chat renderer.
// Code samples and raw HTML never authorize a preview.
export function replyPreviewPaths(text: string, kind: "image" | "html"): Set<string> {
  const paths = new Set<string>();
  if (!text.includes("]")) return paths;
  let tree;
  try { tree = toHast(fromMarkdown(text)); }
  catch { return paths; } // A malformed message must still reach the conversation.
  const nodes = [tree];
  while (nodes.length) {
    const node = nodes.pop()!;
    if ("children" in node) for (const child of node.children) nodes.push(child);
    if (node.type !== "element") continue;
    const value = node.tagName === "img" ? node.properties.src : node.tagName === "a" ? node.properties.href : undefined;
    if (typeof value !== "string") continue;
    if (kind === "html") {
      const path = node.tagName === "a" && sandboxHtmlPath(value);
      if (path) paths.add(path);
      continue;
    }
    if (node.tagName === "a" && !isLocalImageLink(value)) continue;
    const safe = imageSource(value);
    if (!safe || /^(?:https?:|data:|\/\/)/i.test(safe)) continue;
    const path = localImagePath(safe);
    if (path) paths.add(path);
  }
  return paths;
}
