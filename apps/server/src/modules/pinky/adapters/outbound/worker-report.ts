import { fromMarkdown } from "mdast-util-from-markdown";
import { toHast } from "mdast-util-to-hast";

// Compare the content a reader can see. A choice in a URL or an HTML comment
// cannot stand in for an answer. Preserve link destinations, including exports,
// even when the link label changes.
function reportContent(markdown: string) {
  const links = new Set<string>();
  const parts: string[] = [];
  const tree = toHast(fromMarkdown(markdown));
  function visit(node: typeof tree | (typeof tree.children)[number]) {
    if (node.type === "text") {
      parts.push(node.value);
      for (const url of node.value.match(/https?:\/\/[^\s<>"'\x60]+/gi) ?? [])
        links.add(url.replace(/[.,;!?)\]}]+$/, ""));
    }
    if (node.type === "element") {
      const { href, src } = node.properties;
      if (node.tagName === "a" && typeof href === "string") links.add("link:" + href);
      if (node.tagName === "img" && typeof src === "string") links.add("image:" + src);
    }
    if ("children" in node) node.children.forEach(visit);
  }
  visit(tree);
  return { links, text: parts.join("").normalize("NFC") };
}

const status = /실패|오류|에러|미완|미확|미검|미배포|미적용|미실행|불가|보류|중단|차단|대기 중|남아|못했|못한|못함|않[았음은]|안 됨|안 했|안 함|❌/;
const englishStatus = /\b(?:fail(?:ed|ures?|ing)?|errors?|incomplete|unconfirmed|unverified|unfinished|pending|blocked|partial(?:ly)?|skipped|aborted|unable|cannot|not)\b|n['’]t\b/i;
const warning = /⚠|경고|주의|위험|롤백|되돌|복구 절차|\b(?:warnings?|caution|risk|roll[ -]?back|revert)\b/i;

function mentions(text: string, value: string) {
  // Avoid matching a short choice such as B inside Build, or a code prefix.
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?<![A-Za-z0-9_])" + escaped + "(?![A-Za-z0-9_])").test(text);
}

export function preservesReport(original: string, summary: string, answers: readonly string[]) {
  if (original === summary) return true;
  const source = reportContent(original);
  const result = reportContent(summary);
  for (const link of source.links) if (!result.links.has(link)) return false;
  for (const answer of answers) {
    for (const line of answer.split("\n")) {
      const value = line.trim().normalize("NFC");
      if (value && mentions(source.text, value) && !mentions(result.text, value)) return false;
    }
  }
  // Preserve the full line, including the subject and negation. Once a warning
  // starts, keep the following instructions too, even across fenced commands.
  const lines = new Set(result.text.split("\n").map(line => line.trim()));
  let instructions = false;
  for (const line of source.text.split("\n")) {
    instructions ||= warning.test(line);
    if ((instructions || status.test(line) || englishStatus.test(line)) && line.trim() && !lines.has(line.trim())) return false;
  }
  return true;
}
