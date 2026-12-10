import type { RichTextBlock } from "./rich-text";

/**
 * Rich text as Staff type it: blocks separated by blank lines, a block
 * starting "# " to "###### " is a heading of that level, anything else a
 * paragraph (single line breaks kept).
 */
export function blocksFromText(text: string): RichTextBlock[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk): RichTextBlock => {
      const heading = /^(#{1,6})\s+(.*)$/s.exec(chunk);
      if (heading) {
        return { type: "heading", level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6, text: heading[2].trim() };
      }
      return { type: "paragraph", text: chunk };
    });
}

export function textFromBlocks(blocks: RichTextBlock[]): string {
  return blocks
    .map((block) => (block.type === "heading" ? `${"#".repeat(block.level)} ${block.text}` : block.text))
    .join("\n\n");
}
