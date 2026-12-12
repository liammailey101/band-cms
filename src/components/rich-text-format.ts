import type { RichTextBlock } from "./rich-text";

/**
 * Rich text as Staff type it: blocks separated by blank lines. A block
 * starting "# " to "###### " is a heading of that level; one whose lines all
 * start "- " is a list, "1. " a numbered list, and "> " a quote; ![](media:<id>)
 * alone is a photo from the media library; anything else
 * a paragraph (single line breaks kept; a leading "\" keeps a block a paragraph). Inside, **words** are bold, _words_
 * italic, and [words](address) a link (src/components/rich-text-links.ts).
 */
export function blocksFromText(text: string): RichTextBlock[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map(blockFromChunk);
}

function blockFromChunk(chunk: string): RichTextBlock {
  // A leading "\" keeps a paragraph that would otherwise read as another block.
  if (chunk.startsWith("\\")) return { type: "paragraph", text: chunk.slice(1) };
  const heading = /^(#{1,6})\s+(.*)$/s.exec(chunk);
  if (heading) {
    return { type: "heading", level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6, text: heading[2].trim() };
  }
  const photo = PHOTO.exec(chunk);
  if (photo) return { type: "image", media: photo[1].toLowerCase() };
  const lines = chunk.split("\n");
  const bullets = linesMatching(lines, BULLET);
  if (bullets) return { type: "list", ordered: false, items: bullets };
  const numbered = linesMatching(lines, NUMBERED);
  if (numbered) return { type: "list", ordered: true, items: numbered };
  const quoted = linesMatching(lines, QUOTED);
  if (quoted) return { type: "quote", text: quoted.join("\n").trim() };
  return { type: "paragraph", text: chunk };
}

/** A paragraph's text as written, with a leading "\" when it would otherwise read back as a heading, list, quote or photo. */
export function paragraphText(text: string): string {
  return text.startsWith("\\") || blockFromChunk(text.trim()).type !== "paragraph" ? `\\${text}` : text;
}

/** A media item's id (a UUID), as written in a photo block. */
const MEDIA_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const isMediaId = (value: string) => new RegExp(`^${MEDIA_ID}$`, "i").test(value);
/** A photo from the media library, alone in its block: ![](media:<id>). */
const PHOTO = new RegExp(String.raw`^!\[[^\]\n]*\]\(media:(${MEDIA_ID})\)$`, "i");
const BULLET = /^-\s+(\S.*)$/;
const NUMBERED = /^\d{1,3}[.)]\s+(\S.*)$/;
const QUOTED = /^>\s?(.*)$/;

/** Each line's words after its marker, when every line has the marker; otherwise null. */
function linesMatching(lines: string[], marker: RegExp): string[] | null {
  const found = lines.map((line) => marker.exec(line.trim())?.[1]?.trim());
  return found.every((words): words is string => words !== undefined) ? found : null;
}

export function textFromBlocks(blocks: RichTextBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case "heading":
          return `${"#".repeat(block.level)} ${block.text}`;
        case "list":
          return block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : "-"} ${item}`).join("\n");
        case "image":
          return `![](media:${block.media})`;
        case "quote":
          return block.text
            .split("\n")
            .map((line) => `> ${line}`.trimEnd())
            .join("\n");
        default:
          return paragraphText(block.text);
      }
    })
    .join("\n\n");
}

/** Every piece of text a block holds, for the checks and searches that read them all. */
export function textsOf(block: RichTextBlock): string[] {
  return block.type === "list" ? block.items : block.type === "image" ? [] : [block.text];
}
