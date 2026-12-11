import { z } from "zod";
import { defineComponent } from "./definition";
import { inlineRuns, RICH_TEXT_HINT } from "./rich-text-links";

const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
    text: z.string().max(500),
  }),
  z.object({ type: z.literal("paragraph"), text: z.string().max(20_000) }),
]);
/** Rich text as stored: also the shape of Content bodies, such as a News post's. */
export const richTextBlocksSchema = z.array(blockSchema).max(500);
const richTextSchema = z.object({
  blocks: richTextBlocksSchema,
  /** "text": a reading-width column in the middle; "content": lined up with the Page's other Components, lines still kept to reading length. */
  width: z.enum(["text", "content"]).default("text"),
});

export type RichTextBlock = z.infer<typeof blockSchema>;
export type RichTextProps = z.infer<typeof richTextSchema>;

/** The Rich text Component: formatted text written by Staff. */
export function RichText({ blocks, width }: RichTextProps) {
  // Nothing written yet: nothing shown, so an empty block can wait on a Page for its words.
  if (blocks.length === 0) return null;
  return (
    <div className={width === "content" ? "c-rich-text c-rich-text--content" : "c-rich-text"}>
      <RichTextBlocks blocks={blocks} />
    </div>
  );
}

/** A block's words, with its links as ordinary links (opening in the same tab), and always as text, never as markup. */
function Inline({ text }: { text: string }) {
  return inlineRuns(text).map((run, i) => (run.href ? <a key={i} href={run.href}>{run.text}</a> : run.text));
}

/**
 * Blocks shown under a Component's own heading (or straight under the
 * Page's h1 when it has none): headings in them start one level below, so
 * the outline never skips or repeats a level.
 */
export function underHeading(blocks: RichTextBlock[], hasHeading: boolean): RichTextBlock[] {
  const top = hasHeading ? 3 : 2;
  return blocks.map((b) => (b.type === "heading" && b.level < top ? { ...b, level: top } : b));
}

/** Rich text blocks as headings and paragraphs. */
export function RichTextBlocks({ blocks }: { blocks: RichTextBlock[] }) {
  return blocks.map((block, i) => {
    if (block.type === "heading") {
      const Heading = `h${block.level}` as const;
      return (
        <Heading key={i}>
          <Inline text={block.text} />
        </Heading>
      );
    }
    return (
      <p key={i}>
        <Inline text={block.text} />
      </p>
    );
  });
}

export const richTextComponent = defineComponent<RichTextProps>({
  type: "rich-text",
  name: "Rich text",
  description: "Headings and paragraphs of text.",
  schema: richTextSchema,
  defaults: { blocks: [{ type: "paragraph", text: "Write something here." }], width: "text" },
  fields: [
    {
      name: "blocks",
      label: "Text",
      kind: "rich-text",
      hint: RICH_TEXT_HINT,
    },
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "text", label: "A reading-width column in the middle" },
        { value: "content", label: "Lined up with the Page's other Components" },
      ],
    },
  ],
  classNames: [
    { selector: ".c-rich-text", description: "The whole block of text" },
    { selector: ".c-rich-text--content", description: "The block of text, lined up with the Page's other Components" },
    { selector: ".c-rich-text :is(h1, h2, h3, h4, h5, h6)", description: "Its headings" },
    { selector: ".c-rich-text p", description: "Its paragraphs" },
    { selector: ".c-rich-text a", description: "Links in it" },
  ],
  css: `.c-rich-text {
  max-width: 70ch;
  margin-inline: auto;
  padding: var(--bc-space-4) var(--bc-space-3);
}
.c-rich-text--content {
  max-width: var(--bc-content-width);
}
.c-rich-text--content > * {
  max-width: 70ch;
}
.c-rich-text > * + * {
  margin-block-start: var(--bc-space-2);
}
.c-rich-text > :is(h1, h2, h3, h4, h5, h6) {
  margin-block-start: var(--bc-space-4);
}
.c-rich-text > :first-child {
  margin-block-start: 0;
}`,
  render: RichText,
});
