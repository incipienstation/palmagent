import { Fragment, type ReactNode } from "react";
import { Highlight, Prism, type PrismTheme } from "prism-react-renderer";

const theme: PrismTheme = {
  plain: { color: "var(--pds-text-strong)", backgroundColor: "transparent" },
  styles: [
    { types: ["comment", "prolog", "doctype"], style: { color: "var(--muted-foreground)" } },
    { types: ["keyword", "tag", "boolean"], style: { color: "var(--primary)" } },
    { types: ["string", "attr-value"], style: { color: "var(--pds-text-success)" } },
    { types: ["number", "constant", "symbol"], style: { color: "var(--pds-text-on-warning-subtle)" } },
    { types: ["function", "class-name"], style: { color: "var(--pds-text-on-info-subtle)" } },
  ],
};
const aliases: Record<string, string> = { js: "javascript", ts: "typescript", sh: "bash", shell: "bash", py: "python", yml: "yaml", html: "markup" };

export default function CodeHighlight({ source, language, renderLine }: {
  source: string;
  language: string;
  renderLine?: (content: ReactNode, index: number) => ReactNode;
}) {
  const name = aliases[language.toLowerCase()] ?? language.toLowerCase();
  if (!Object.hasOwn(Prism.languages, name)) return <>{renderLine ? source.split("\n").map(renderLine) : source}</>;
  return <Highlight code={source} language={name} theme={theme}>
    {({ tokens, getTokenProps }) => tokens.map((line, index) => {
      const content = line.filter(token => !token.empty).map((token, key) => <span key={key} {...getTokenProps({ token })} />);
      return renderLine ? renderLine(content.length ? content : "", index) : <Fragment key={index}>{index > 0 && "\n"}{content}</Fragment>;
    })}
  </Highlight>;
}
