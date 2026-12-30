import { sandboxHtmlPath } from "@palmagent/shared";
import type { Element, Root } from "hast";
import { imageSource, isLocalImageLink, localImagePath } from "./image-source";

/** Explicit images take precedence. Preserve each text link and show its file once. */
export function linkedImagePreviews() {
  return (tree: Root) => {
    const shown = new Set<string>();
    const links: Element[] = [];
    function visit(parent: Root | Element) {
      for (const node of parent.children) {
        if (node.type !== "element") continue;
        const { src, href } = node.properties;
        if (node.tagName === "a" && typeof href === "string" && sandboxHtmlPath(href)) node.properties.previewHtml = true;
        if (node.tagName === "img" && typeof src === "string") shown.add(localImagePath(imageSource(src)) ?? "");
        if (node.tagName === "a" && typeof href === "string" && isLocalImageLink(href)
          && !node.children.some(child => child.type === "element" && child.tagName === "img")) links.push(node);
        visit(node);
      }
    }
    visit(tree);
    for (const link of links) {
      const path = localImagePath(imageSource(String(link.properties.href)));
      if (path && !shown.has(path)) {
        link.properties.previewImage = true;
        shown.add(path);
      }
    }
  };
}
