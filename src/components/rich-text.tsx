import { z } from "zod";
import { defineComponent } from "./definition";

const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
    text: z.string().max(500),
  }),
  z.object({ type: z.literal("paragraph"), text: z.string().max(20_000) }),
]);
const richTextSchema = z.object({ blocks: z.array(blockSchema).max(500) });

export type RichTextBlock = z.infer<typeof blockSchema>;
export type RichTextProps = z.infer<typeof richTextSchema>;

/** The Rich text Component: formatted text written by Staff. */
export function RichText({ blocks }: RichTextProps) {
  return (
    <div className="c-rich-text">
      {blocks.map((block, i) => {
        if (block.type === "heading") {
          const Heading = `h${block.level}` as const;
          return <Heading key={i}>{block.text}</Heading>;
        }
        return <p key={i}>{block.text}</p>;
      })}
    </div>
  );
}

export const richTextComponent = defineComponent<RichTextProps>({
  type: "rich-text",
  name: "Rich text",
  description: "Headings and paragraphs of text.",
  schema: richTextSchema,
  defaults: { blocks: [{ type: "paragraph", text: "Write something here." }] },
  fields: [
    {
      name: "blocks",
      label: "Text",
      kind: "rich-text",
      hint: "Leave a blank line between paragraphs. Start a line with # for a main heading, ## for a smaller one.",
    },
  ],
  classNames: [
    { selector: ".c-rich-text", description: "The whole block of text" },
    { selector: ".c-rich-text :is(h1, h2, h3, h4, h5, h6)", description: "Its headings" },
    { selector: ".c-rich-text p", description: "Its paragraphs" },
  ],
  css: `.c-rich-text {
  max-width: 70ch;
  margin-inline: auto;
  padding: var(--bc-space-4) var(--bc-space-3);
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
