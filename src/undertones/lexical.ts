import type { RichTextBlock } from "../components/rich-text";

/**
 * Payload's Lexical rich text, as the Undertones site stored it, read into
 * Band CMS rich text: headings and paragraphs of plain text. Links keep
 * their words but not where they go, and bold or italic is not kept, since
 * Band CMS rich text holds neither. Lists become a paragraph of lines.
 */

type LexicalNode = { type?: string; tag?: string; text?: string; children?: LexicalNode[] };

const childrenOf = (node: LexicalNode | undefined) => (Array.isArray(node?.children) ? node.children : []);

function inline(node: LexicalNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "linebreak") return "\n";
  if (node.type === "tab") return "\t";
  return childrenOf(node).map(inline).join("");
}

function listLines(list: LexicalNode, depth = 0): string[] {
  const numbered = list.tag === "ol";
  let n = 0;
  return childrenOf(list).flatMap((item) => {
    const nested = childrenOf(item).filter((c) => c.type === "list");
    const own = childrenOf(item)
      .filter((c) => c.type !== "list")
      .map(inline)
      .join("")
      .trim();
    const lines = nested.flatMap((l) => listLines(l, depth + 1));
    if (!own) return lines;
    n += 1;
    return [`${"  ".repeat(depth)}${numbered ? `${n}.` : "•"} ${own}`, ...lines];
  });
}

export function blocksFromLexical(value: unknown): RichTextBlock[] {
  const root = (value as { root?: LexicalNode } | null)?.root;
  return childrenOf(root).flatMap((node): RichTextBlock[] => {
    if (node.type === "heading") {
      const text = inline(node).trim();
      const level = Number(/^h([1-6])$/.exec(node.tag ?? "")?.[1] ?? 2) as 1 | 2 | 3 | 4 | 5 | 6;
      return text ? [{ type: "heading", level, text }] : [];
    }
    const text = (node.type === "list" ? listLines(node).join("\n") : inline(node)).trim();
    return text ? [{ type: "paragraph", text }] : [];
  });
}

/** Lexical rich text as plain text, paragraphs separated by a blank line, such as for lyrics. */
export function textFromLexical(value: unknown): string {
  return blocksFromLexical(value)
    .map((b) => b.text)
    .join("\n\n");
}

/** Whether the rich text has links, whose addresses Band CMS rich text cannot keep. */
export function hasLinks(value: unknown): boolean {
  const walk = (node: LexicalNode): boolean => node.type === "link" || node.type === "autolink" || childrenOf(node).some(walk);
  const root = (value as { root?: LexicalNode } | null)?.root;
  return root ? walk(root) : false;
}
