import type { RichTextBlock } from "../components/rich-text";
import { isRichTextHref } from "../components/rich-text-links";
import { textsOf } from "../components/rich-text-format";

/**
 * Payload's Lexical rich text, as the Undertones site stored it, read into
 * Band CMS rich text: headings and paragraphs, with links written as
 * [the words](address). A link to an address Band CMS refuses keeps only its
 * words. Bold or italic is not kept, since Band CMS rich text has neither.
 * Lists become a paragraph of lines.
 */

type LexicalNode = { type?: string; tag?: string; text?: string; fields?: { url?: unknown }; children?: LexicalNode[] };
type Links = "written" | "words only";

const isLink = (node: LexicalNode) => node.type === "link" || node.type === "autolink";

const childrenOf = (node: LexicalNode | undefined) => (Array.isArray(node?.children) ? node.children : []);
const rootOf = (value: unknown) => (value as { root?: LexicalNode } | null)?.root;

/** A link's address as Band CMS reads it: brackets and spaces escaped, so they cannot end the link early. */
const addressOf = (node: LexicalNode) =>
  typeof node.fields?.url === "string" ? node.fields.url.trim().replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29") : "";

/** A link's words as Band CMS reads them: no brackets or line breaks, which would end the link early. */
const wordsOf = (words: string) => words.replace(/[[\]]/g, "").replace(/\s+/g, " ");

/** A body's links, words and address as they would be written; for saying which cannot be. */
export function linksIn(value: unknown): { words: string; address: string }[] {
  const walk = (node: LexicalNode): { words: string; address: string }[] => [
    ...(isLink(node) ? [{ words: wordsOf(inline(node, "words only")), address: addressOf(node) }] : []),
    ...childrenOf(node).flatMap(walk),
  ];
  const root = rootOf(value);
  return root ? walk(root) : [];
}

/** Whether a link can be written as one: it has words, and an address Band CMS links to. */
export const canWriteLink = (link: { words: string; address: string }) => link.words.trim() !== "" && isRichTextHref(link.address);

function inline(node: LexicalNode, links: Links): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "linebreak") return "\n";
  if (node.type === "tab") return "\t";
  const words = childrenOf(node)
    .map((child) => inline(child, links))
    .join("");
  if (!isLink(node) || links === "words only") return words;
  const link = { words: wordsOf(words), address: addressOf(node) };
  return canWriteLink(link) ? `[${link.words}](${link.address})` : words;
}

function listLines(list: LexicalNode, links: Links, depth = 0): string[] {
  const numbered = list.tag === "ol";
  let n = 0;
  return childrenOf(list).flatMap((item) => {
    const nested = childrenOf(item).filter((c) => c.type === "list");
    const own = childrenOf(item)
      .filter((c) => c.type !== "list")
      .map((c) => inline(c, links))
      .join("")
      .trim();
    const lines = nested.flatMap((l) => listLines(l, links, depth + 1));
    if (!own) return lines;
    n += 1;
    return [`${"  ".repeat(depth)}${numbered ? `${n}.` : "•"} ${own}`, ...lines];
  });
}

export function blocksFromLexical(value: unknown, links: Links = "written"): RichTextBlock[] {
  return childrenOf(rootOf(value)).flatMap((node): RichTextBlock[] => {
    if (node.type === "heading") {
      const text = inline(node, links).trim();
      const level = Number(/^h([1-6])$/.exec(node.tag ?? "")?.[1] ?? 2) as 1 | 2 | 3 | 4 | 5 | 6;
      return text ? [{ type: "heading", level, text }] : [];
    }
    const text = (node.type === "list" ? listLines(node, links).join("\n") : inline(node, links)).trim();
    return text ? [{ type: "paragraph", text }] : [];
  });
}

/** Lexical rich text as plain text, paragraphs separated by a blank line and links as their words only, such as for lyrics. */
export function textFromLexical(value: unknown): string {
  return blocksFromLexical(value, "words only")
    .flatMap(textsOf)
    .join("\n\n");
}
