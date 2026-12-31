import { sandboxHtmlPath } from "@palmagent/shared";
import type { Element, Root } from "hast";
import { imageSource, isLocalImageLink, localImagePath } from "./image-source";

// Inline formatting can wrap a link. Keep its preview with the surrounding text block.
const textBlocks = new Set(["p", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"]);

/** Explicit images take precedence. Preserve each text link and show its file once. */
export function linkedImagePreviews() {
  return (tree: Root) => {
    const shown = new Set<string>();
    const links: { block: Element; href: string; alt: string }[] = [];
    function visit(parent: Root | Element, block?: Element) {
      for (const node of parent.children) {
        if (node.type !== "element") continue;
        const { src, href } = node.properties;
        if (node.tagName === "a" && typeof href === "string" && sandboxHtmlPath(href)) node.properties.previewHtml = true;
        if (node.tagName === "img" && typeof src === "string") shown.add(localImagePath(imageSource(src)) ?? "");
        if (block && node.tagName === "a" && typeof href === "string" && isLocalImageLink(href)
          && !node.children.some(child => child.type === "element" && child.tagName === "img")) {
          const label = node.children[0];
          const alt = node.children.length === 1 && label.type === "text" ? label.value : "Linked image";
          links.push({ block, href, alt });
        }
        visit(node, textBlocks.has(node.tagName) ? node : block);
      }
    }
    visit(tree);
    for (const { block, href, alt } of links) {
      const path = localImagePath(imageSource(href));
      if (path && !shown.has(path)) {
        block.children.push({
          type: "element", tagName: "img", properties: { src: href, alt, previewImage: true }, children: [],
        });
        shown.add(path);
      }
    }
  };
}
