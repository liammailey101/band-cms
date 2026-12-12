import { blocksFromText } from "@/components/rich-text-format";
import { inlineRuns, isRichTextHref } from "@/components/rich-text-links";

/** Editor content as the editor (Tiptap) holds it: the parts of it rich text can keep. */
export type EditorNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: EditorNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

/** Stored rich text, as Staff would type it (src/components/rich-text-format.ts), opened in the editor. */
export function docFromText(text: string): EditorNode {
  const blocks = blocksFromText(text).map((block): EditorNode => {
    const content = inlineNodes(block.text);
    const node: EditorNode = block.type === "heading" ? { type: "heading", attrs: { level: block.level } } : { type: "paragraph" };
    return content.length > 0 ? { ...node, content } : node;
  });
  // The editor always has somewhere to type.
  return { type: "doc", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] };
}

function inlineNodes(text: string): EditorNode[] {
  return text.split("\n").flatMap((line, i) => [
    ...(i > 0 ? [{ type: "hardBreak" }] : []),
    ...inlineRuns(line)
      .filter((run) => run.text)
      .map((run): EditorNode => (run.href ? { type: "text", text: run.text, marks: [{ type: "link", attrs: { href: run.href } }] } : { type: "text", text: run.text })),
  ]);
}

/** The editor's content saved as rich text: the same text a form would have sent, so it is checked and stored as before. */
export function textFromDoc(doc: EditorNode): string {
  return (doc.content ?? [])
    .map((node) => {
      const words = inlineText(node.content ?? []).trim();
      if (!words) return "";
      const level = node.type === "heading" ? Number(node.attrs?.level) : 0;
      return level >= 1 && level <= 6 ? `${"#".repeat(level)} ${words}` : words;
    })
    .filter(Boolean)
    .join("\n\n");
}

function inlineText(nodes: EditorNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "\n";
      const text = node.text ?? inlineText(node.content ?? []);
      const href = node.marks?.find((mark) => mark.type === "link")?.attrs?.href;
      // Words a link can't hold ([words](address) has no room for "]" or a line break) stay plain words.
      return typeof href === "string" && isRichTextHref(href) && text.trim() && !/[\]\n]/.test(text) ? `[${text}](${href})` : text;
    })
    .join("");
}

/** The address for the chosen words: a web address (https:// added if left off), an email, or a place on the Site. */
export function linkAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  const full = /^(https?:\/\/|mailto:|\/|#)/i.test(text) ? text : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
  return isRichTextHref(full) ? full : null;
}
