import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { inlineRuns, isRichTextHref, readableText, refusedHrefs } from "./rich-text-links";
import { RichText, RichTextBlocks, richTextBlocksSchema, richTextComponent, type RichTextProps } from "./rich-text";

describe("links in rich text", () => {
  it("accepts web, mailto and Site addresses, and nothing else", () => {
    for (const ok of ["https://example.com/a?b=1", "http://old.example.co.uk", "mailto:info@example.com", "/tour-dates", "/news/a-post?x=1", "#lyrics"]) {
      expect(isRichTextHref(ok), ok).toBe(true);
    }
    for (const bad of ["javascript:alert(1)", "//evil.example", "ftp://x.example", "https://user:pw@x.example", "mailto:nobody", "tour", "data:text/html,x"]) {
      expect(isRichTextHref(bad), bad).toBe(false);
    }
  });

  it("splits text into plain and linked runs, leaving refused links as typed", () => {
    expect(inlineRuns("See [our tour](/tour) and [the shop](https://shop.example.com).")).toEqual([
      { text: "See " },
      { text: "our tour", href: "/tour" },
      { text: " and " },
      { text: "the shop", href: "https://shop.example.com" },
      { text: "." },
    ]);
    expect(inlineRuns("[x](javascript:alert(1))")).toEqual([{ text: "[x](javascript:alert(1))" }]);
    expect(inlineRuns("No links [here].")).toEqual([{ text: "No links [here]." }]);
    expect(refusedHrefs("[a](/ok) [b](javascript:x)")).toEqual(["javascript:x"]);
    expect(readableText("See [our tour](/tour).")).toBe("See our tour.");
  });

  it("renders links on Sites as ordinary links, never as markup", () => {
    const html = renderToStaticMarkup(<RichTextBlocks blocks={[{ type: "paragraph", text: "Read [<b>this</b>](https://example.com/a&b) now." }]} />);
    expect(html).toBe('<p>Read <a href="https://example.com/a&amp;b">&lt;b&gt;this&lt;/b&gt;</a> now.</p>');
  });

  it("still reads stored text from before links existed, showing a refused link as typed", () => {
    expect(richTextBlocksSchema.safeParse([{ type: "paragraph", text: "See note [1](note)" }]).success).toBe(true);
    expect(renderToStaticMarkup(<RichTextBlocks blocks={[{ type: "paragraph", text: "See note [1](note)" }]} />)).toBe("<p>See note [1](note)</p>");
  });

  it("sits in a reading-width column by default, or lines up with the Page's content width when asked", () => {
    const blocks = [{ type: "paragraph" as const, text: "Hi" }];
    const defaults = richTextComponent.schema.parse({ blocks }) as RichTextProps;
    expect(renderToStaticMarkup(<RichText {...defaults} />)).toBe('<div class="c-rich-text"><p>Hi</p></div>');
    expect(renderToStaticMarkup(<RichText blocks={blocks} width="content" />)).toBe('<div class="c-rich-text c-rich-text--content"><p>Hi</p></div>');
  });
});
