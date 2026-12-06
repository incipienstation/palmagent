import { imageSource, isLocalImageLink, localImagePath } from "@palmagent/shared";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";

// Resolve Markdown references and escaped destinations the same way as the chat renderer.
// Code samples and raw HTML never become image references.
export function replyImagePaths(text: string): Set<string> {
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
    if (typeof value !== "string" || (node.tagName === "a" && !isLocalImageLink(value))) continue;
    const safe = imageSource(value);
    if (!safe || /^(?:https?:|data:|\/\/)/i.test(safe)) continue;
    const path = localImagePath(safe);
    if (path) paths.add(path);
  }
  return paths;
}
