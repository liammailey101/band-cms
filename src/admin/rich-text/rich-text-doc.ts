import type { RichTextBlock } from "@/components/rich-text";
import { isUuid } from "../uuid";
import { blocksFromText, paragraphText } from "@/components/rich-text-format";
import { emphasisRuns, inlineRuns, isRichTextHref, plainWords } from "@/components/rich-text-links";

/** Editor content as the editor (Tiptap) holds it: the parts of it rich text can keep. */
export type EditorNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: EditorNode[];
  marks?: EditorMark[];
  text?: string;
};
type EditorMark = { type: string; attrs?: Record<string, unknown> };

/** Stored rich text, as Staff would type it (src/components/rich-text-format.ts), opened in the editor. */
export function docFromText(text: string): EditorNode {
  const blocks = blocksFromText(text).map(nodeOf);
  // The editor always has somewhere to type.
  return { type: "doc", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] };
}

function nodeOf(block: RichTextBlock): EditorNode {
  switch (block.type) {
    case "heading":
      return withContent({ type: "heading", attrs: { level: block.level } }, inlineNodes(block.text));
    case "list":
      return { type: block.ordered ? "orderedList" : "bulletList", content: block.items.map((item) => ({ type: "listItem", content: [paragraph(item)] })) };
    case "quote":
      return { type: "blockquote", content: [paragraph(block.text)] };
    case "image":
      return { type: "mediaImage", attrs: { media: block.media } };
    default:
      return paragraph(block.text);
  }
}

const paragraph = (text: string) => withContent({ type: "paragraph" }, inlineNodes(text));
const withContent = (node: EditorNode, content: EditorNode[]): EditorNode => (content.length > 0 ? { ...node, content } : node);

function inlineNodes(text: string): EditorNode[] {
  return text.split("\n").flatMap((line, i) => [
    ...(i > 0 ? [{ type: "hardBreak" }] : []),
    ...inlineRuns(line).flatMap((run) =>
      emphasisRuns(run.text)
        .filter((part) => part.text)
        .map((part): EditorNode => {
          const marks: EditorMark[] = [...(part.bold ? [{ type: "bold" }] : []), ...(part.italic ? [{ type: "italic" }] : []), ...(run.href ? [{ type: "link", attrs: { href: run.href } }] : [])];
          return marks.length > 0 ? { type: "text", text: part.text, marks } : { type: "text", text: part.text };
        }),
    ),
  ]);
}

/** The editor's content saved as rich text: the same text a form would have sent, so it is checked and stored as before. */
export function textFromDoc(doc: EditorNode): string {
  return (doc.content ?? [])
    .map(blockText)
    .filter(Boolean)
    .join("\n\n");
}

function blockText(node: EditorNode): string {
  const children = node.content ?? [];
  switch (node.type) {
    case "bulletList":
    case "orderedList": {
      // A list item is one line: its line breaks and paragraphs become spaces.
      const items = children.map((item) => (item.content ?? []).map((part) => inlineText(part.content ?? []).replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join(" ")).filter(Boolean);
      return items.map((item, i) => `${node.type === "orderedList" ? `${i + 1}.` : "-"} ${item}`).join("\n");
    }
    case "mediaImage": {
      const media = String(node.attrs?.media ?? "");
      return isUuid(media) ? `![](media:${media})` : "";
    }
    case "blockquote": {
      const lines = children.map((part) => inlineText(part.content ?? []).trim()).filter(Boolean);
      return lines.join("\n").split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
    }
    default: {
      const words = inlineText(children).trim();
      if (!words) return "";
      const level = node.type === "heading" ? Number(node.attrs?.level) : 0;
      return level >= 1 && level <= 6 ? `${"#".repeat(level)} ${words}` : paragraphText(words);
    }
  }
}

function inlineText(nodes: EditorNode[]): string {
  return linkGroups(nodes)
    .map(({ href, parts }) => {
      const marked = parts.map(markedText).join("");
      const words = parts.map((part) => part.text ?? "").join("");
      // Words a link can't hold ([words](address) has no room for "]" or a line break) stay plain words.
      return href !== undefined && isRichTextHref(href) && words.trim() && !/[\]\n]/.test(words) ? `[${marked}](${href})` : marked;
    })
    .join("");
}

/** Side-by-side pieces linking to the same address, kept together as one link (its words may be partly bold). */
function linkGroups(nodes: EditorNode[]): { href?: string; parts: EditorNode[] }[] {
  const groups: { href?: string; parts: EditorNode[] }[] = [];
  for (const node of nodes) {
    const found = node.marks?.find((mark) => mark.type === "link")?.attrs?.href;
    const href = typeof found === "string" ? found : undefined;
    const last = groups.at(-1);
    if (href !== undefined && last?.href === href) last.parts.push(node);
    else groups.push({ href, parts: [node] });
  }
  return groups;
}

function markedText(node: EditorNode): string {
  if (node.type === "hardBreak") return "\n";
  const has = (type: string) => node.marks?.some((mark) => mark.type === type) ?? false;
  return emphasised(plainWords(node.text ?? inlineText(node.content ?? [])), has("bold"), has("italic"));
}

/** Bold as **words** and italic as _words_, with any spaces at either end left outside the marks (where they still read as marks). */
function emphasised(text: string, bold: boolean, italic: boolean) {
  const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  if (!words || (!bold && !italic)) return text;
  const inner = italic ? `_${words}_` : words;
  return `${before}${bold ? `**${inner}**` : inner}${after}`;
}

/** The address for the chosen words: a web address (https:// added if left off), an email, or a place on the Site. */
export function linkAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  const full = /^(https?:\/\/|mailto:|\/|#)/i.test(text) ? text : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
  return isRichTextHref(full) ? full : null;
}
