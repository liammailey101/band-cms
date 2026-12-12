import { z } from "zod";
import { defineComponent } from "./definition";
import { noMedia, type MediaLookup } from "./media";
import { emphasisRuns, inlineRuns, RICH_TEXT_HINT } from "./rich-text-links";

const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
    text: z.string().max(500),
  }),
  z.object({ type: z.literal("paragraph"), text: z.string().max(20_000) }),
  z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(z.string().max(2_000)).min(1).max(200) }),
  z.object({ type: z.literal("quote"), text: z.string().max(20_000) }),
  /** A photo from the Artist's media library, shown with its alt text and caption from there. */
  z.object({ type: z.literal("image"), media: z.string().uuid() }),
]);
/** Rich text as stored: also the shape of Content bodies, such as a News post's. */
export const richTextBlocksSchema = z.array(blockSchema).max(500);
const richTextSchema = z.object({
  blocks: richTextBlocksSchema,
  /** "text": a reading-width column in the middle; "content": lined up with the Page's other Components, lines still kept to reading length. */
  width: z.enum(["text", "content"]).default("text"),
});

export type RichTextBlock = z.infer<typeof blockSchema>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The ids of every photo block in rich text anywhere inside `value` (a Component's settings, or the data loaded for a Page), for the Page to fetch. */
export function imageIdsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(imageIdsIn);
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return [];
  const record = value as Record<string, unknown>;
  if (record.type === "image" && typeof record.media === "string") return UUID.test(record.media) ? [record.media] : [];
  return Object.values(record).flatMap(imageIdsIn);
}
export type RichTextProps = z.infer<typeof richTextSchema>;

/** The Rich text Component: formatted text written by Staff. */
export function RichText({ blocks, width, media }: RichTextProps & { media?: MediaLookup }) {
  // Nothing written yet: nothing shown, so an empty block can wait on a Page for its words.
  if (blocks.length === 0) return null;
  return (
    <div className={width === "content" ? "c-rich-text c-rich-text--content" : "c-rich-text"}>
      <RichTextBlocks blocks={blocks} media={media} />
    </div>
  );
}

/** A block's words, with its links as ordinary links (opening in the same tab) and its bold and italic words, always as text, never as markup. */
function Inline({ text }: { text: string }) {
  return inlineRuns(text).map((run, i) => (run.href ? <a key={i} href={run.href}>{<Emphasis text={run.text} />}</a> : <Emphasis key={i} text={run.text} />));
}

function Emphasis({ text }: { text: string }) {
  return emphasisRuns(text).map((run, i) => {
    const words = run.italic ? <em key={i}>{run.text}</em> : run.text;
    return run.bold ? <strong key={i}>{words}</strong> : words;
  });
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

/** Rich text blocks as headings, paragraphs, lists, quotes and photos (`media` finds a photo; one that is gone is left out). */
export function RichTextBlocks({ blocks, media = noMedia }: { blocks: RichTextBlock[]; media?: MediaLookup }) {
  return blocks.map((block, i) => {
    if (block.type === "image") {
      const photo = media(block.media);
      if (!photo || photo.kind !== "image") return null;
      return (
        <figure key={i}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.src} srcSet={photo.srcSet} sizes="(min-width: 70ch) 70ch, 100vw" alt={photo.alt ?? ""} width={photo.width ?? undefined} height={photo.height ?? undefined} loading="lazy" />
          {photo.caption ? <figcaption>{photo.caption}</figcaption> : null}
        </figure>
      );
    }
    if (block.type === "list") {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List key={i}>
          {block.items.map((item, j) => (
            <li key={j}>
              <Inline text={item} />
            </li>
          ))}
        </List>
      );
    }
    if (block.type === "quote") {
      return (
        <blockquote key={i}>
          <p>
            <Inline text={block.text} />
          </p>
        </blockquote>
      );
    }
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
  description: "Headings, paragraphs, lists, quotes and photos.",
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
    { selector: ".c-rich-text :is(ul, ol)", description: "Its lists" },
    { selector: ".c-rich-text blockquote", description: "Its quotes" },
    { selector: ".c-rich-text figure", description: "Its photos, each with its caption from the media library" },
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
