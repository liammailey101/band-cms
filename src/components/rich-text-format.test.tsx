import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { imageIdsIn, RichTextBlocks, richTextBlocksSchema } from "./rich-text";
import { blocksFromText, textFromBlocks } from "./rich-text-format";
import { mediaIdsOf } from "./registry";
import { emphasisRuns, readableText } from "./rich-text-links";

describe("rich text as typed: lists, quotes, bold and italic (#126)", () => {
  it("reads lines all starting '- ' as a list, '1. ' as a numbered list and '> ' as a quote", () => {
    expect(blocksFromText("- Derry\n- Belfast\n\n1. Teenage Kicks\n2. Jimmy Jimmy\n\n> Best band ever\n> — John Peel")).toEqual([
      { type: "list", ordered: false, items: ["Derry", "Belfast"] },
      { type: "list", ordered: true, items: ["Teenage Kicks", "Jimmy Jimmy"] },
      { type: "quote", text: "Best band ever\n— John Peel" },
    ]);
  });

  it("keeps a block that only partly looks like a list as the paragraph it always was", () => {
    expect(blocksFromText("Setlist:\n- one\n- two")).toEqual([{ type: "paragraph", text: "Setlist:\n- one\n- two" }]);
    expect(blocksFromText("1979 was a good year.")).toEqual([{ type: "paragraph", text: "1979 was a good year." }]);
  });

  it("writes every kind of block back as it was typed", () => {
    const text = "## Live\n\n- Derry\n- Belfast\n\n1. One\n2. Two\n\n> Quoted\n> words\n\nA **bold** and _italic_ [link](/tour).";
    expect(textFromBlocks(blocksFromText(text))).toBe(text);
  });

  it("stores lists and quotes in the checked shape", () => {
    expect(richTextBlocksSchema.safeParse([{ type: "list", ordered: false, items: ["a"] }, { type: "quote", text: "b" }]).success).toBe(true);
    expect(richTextBlocksSchema.safeParse([{ type: "list", ordered: false, items: [] }]).success).toBe(false);
  });

  it("finds bold as **words** and italic as _words_, leaving stray marks and snake_case words alone", () => {
    expect(emphasisRuns("A **bold** and _italic_ word")).toEqual([
      { text: "A " },
      { text: "bold", bold: true },
      { text: " and " },
      { text: "italic", italic: true },
      { text: " word" },
    ]);
    expect(emphasisRuns("**_both_**")).toEqual([{ text: "both", bold: true, italic: true }]);
    expect(emphasisRuns("2 * 3 * 4, file_name_here, ** spaced **, _ x _")).toEqual([{ text: "2 * 3 * 4, file_name_here, ** spaced **, _ x _" }]);
    expect(readableText("A **bold** [_link_](/x)")).toBe("A bold link");
  });

  it("shows lists, quotes, bold and italic on Sites, as text, never as markup", () => {
    const html = renderToStaticMarkup(
      <RichTextBlocks
        blocks={[
          { type: "list", ordered: false, items: ["**<b>One</b>**", "[Two](/two)"] },
          { type: "list", ordered: true, items: ["First"] },
          { type: "quote", text: "_Great_\nband" },
          { type: "paragraph", text: "See [**the** dates](/tour)." },
        ]}
      />,
    );
    expect(html).toBe(
      '<ul><li><strong>&lt;b&gt;One&lt;/b&gt;</strong></li><li><a href="/two">Two</a></li></ul>' +
        "<ol><li>First</li></ol>" +
        "<blockquote><p><em>Great</em>\nband</p></blockquote>" +
        '<p>See <a href="/tour"><strong>the</strong> dates</a>.</p>',
    );
  });
});

describe("photos in rich text (#126)", () => {
  const id = "0b9c3a3e-6a35-4d5e-9b1f-2f2a1c3d4e5f";
  const photo = { id, kind: "image" as const, title: "Gig", alt: "The band on stage", width: 800, height: 600, src: `/_media/${id}/w800.webp`, srcSet: `/_media/${id}/w400.webp 400w, /_media/${id}/w800.webp 800w`, caption: "Derry, 1979", credit: "", focus: null };

  it("reads a block of just ![](media:id) as a photo from the media library, and writes it back", () => {
    expect(blocksFromText(`Before\n\n![](media:${id})\n\nAfter`)).toEqual([
      { type: "paragraph", text: "Before" },
      { type: "image", media: id },
      { type: "paragraph", text: "After" },
    ]);
    expect(textFromBlocks([{ type: "image", media: id }])).toBe(`![](media:${id})`);
    expect(blocksFromText("![](media:not-an-id)")).toEqual([{ type: "paragraph", text: "![](media:not-an-id)" }]);
  });

  it("shows the photo with its alt text and library caption, and nothing for one that is gone", () => {
    const html = renderToStaticMarkup(<RichTextBlocks blocks={[{ type: "image", media: id }, { type: "image", media: "gone" }]} media={(found) => (found === id ? photo : null)} />);
    expect(html).toBe(
      `<figure><img src="/_media/${id}/w800.webp" srcSet="/_media/${id}/w400.webp 400w, /_media/${id}/w800.webp 800w" sizes="(min-width: 70ch) 70ch, 100vw" alt="The band on stage" width="800" height="600" loading="lazy"/><figcaption>Derry, 1979</figcaption></figure>`,
    );
  });

  it("counts a Rich text Component's photos among the Page's media (fetched, and checked for alt text before publishing)", () => {
    expect(mediaIdsOf({ components: [{ type: "rich-text", props: { blocks: [{ type: "paragraph", text: "x" }, { type: "image", media: id }], width: "text" } }] })).toEqual([id]);
  });

  it("finds the photos anywhere in loaded data, for the page to fetch them", () => {
    expect(imageIdsIn([{ body: [{ type: "paragraph", text: "x" }, { type: "image", media: id }] }, null, "text", { type: "image", media: "not-an-id" }])).toEqual([id]);
  });
});
