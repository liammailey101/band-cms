export type RichTextBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "paragraph"; text: string };

export type RichTextProps = { blocks: RichTextBlock[] };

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
