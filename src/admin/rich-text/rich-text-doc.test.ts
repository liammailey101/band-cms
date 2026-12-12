import { describe, expect, it } from "vitest";
import { blocksFromText, textFromBlocks } from "@/components/rich-text-format";
import { docFromText, linkAddress, textFromDoc } from "./rich-text-doc";

describe("rich text in the editor", () => {
  it("opens headings, paragraphs, line breaks and links as editor content", () => {
    expect(docFromText("## Tour\n\nSee [the dates](/tour) now\nor later")).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Tour" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "See " },
            { type: "text", text: "the dates", marks: [{ type: "link", attrs: { href: "/tour" } }] },
            { type: "text", text: " now" },
            { type: "hardBreak" },
            { type: "text", text: "or later" },
          ],
        },
      ],
    });
  });

  it("saves existing text unchanged", () => {
    for (const text of [
      "",
      "One paragraph.",
      "# Main\n\n## Smaller\n\n###### Smallest",
      "Line one\nLine two\n\nNext paragraph",
      "Email [us](mailto:a@example.com) or see [the list](https://example.com/a?b=1#c).",
      "A [refused](javascript:alert(1)) link and a [broken one(here) stay as typed.",
      "[Home →](/)  [Latest news →](/news)",
      "Brackets [like this] and (this) are words.",
      "- Derry\n- Belfast\n\n1. One\n2. [Two](/two)\n\n> Quoted\n> words",
      "A **bold**, _italic_ and **_both_** [**linked**](/x) word.",
      "2 * 3 and file_name_here stay as typed.",
      "Before\n\n![](media:0b9c3a3e-6a35-4d5e-9b1f-2f2a1c3d4e5f)\n\nAfter",
    ]) {
      expect(textFromDoc(docFromText(text))).toBe(text);
    }
  });

  it("drops empty paragraphs and trims what the editor leaves around blocks", () => {
    expect(
      textFromDoc({
        type: "doc",
        content: [
          { type: "paragraph" },
          { type: "paragraph", content: [{ type: "text", text: "  Words  " }, { type: "hardBreak" }] },
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Next" }] },
        ],
      }),
    ).toBe("Words\n\n### Next");
  });

  it("saves linked words as [words](address)", () => {
    expect(
      textFromDoc({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Tickets", marks: [{ type: "link", attrs: { href: "https://example.com/t" } }] }] }],
      }),
    ).toBe("[Tickets](https://example.com/t)");
  });
});

describe("lists, quotes, bold and italic in the editor", () => {
  it("opens them as the editor's own lists, quotes and marks", () => {
    expect(docFromText("- **One**\n- Two\n\n> _Said_")).toEqual({
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One", marks: [{ type: "bold" }] }] }] },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Two" }] }] },
          ],
        },
        { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Said", marks: [{ type: "italic" }] }] }] },
      ],
    });
  });

  it("saves marks with the spaces outside them, and a quote's paragraphs as its lines", () => {
    const bold = [{ type: "bold" }];
    expect(
      textFromDoc({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "see " , marks: bold }, { type: "text", text: "this", marks: [...bold, { type: "link", attrs: { href: "/x" } }] }, { type: "text", text: " now ", marks: bold }, { type: "text", text: "ok" }] },
          { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }, { type: "paragraph", content: [{ type: "text", text: "Two" }] }] },
          { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }, { type: "hardBreak" }, { type: "text", text: "B" }] }] }, { type: "listItem", content: [{ type: "paragraph" }] }] },
        ],
      }),
    ).toBe("**see** [**this**](/x) **now** ok\n\n> One\n> Two\n\n1. A B");
  });
});

describe("text that only looks like formatting (#126)", () => {
  it("keeps an older paragraph that reads like a list, quote or heading as that paragraph", () => {
    const stored = textFromBlocks([{ type: "paragraph", text: "- not\n- a list" }, { type: "paragraph", text: "> said" }, { type: "paragraph", text: "\\back" }]);
    expect(stored).toBe("\\- not\n- a list\n\n\\> said\n\n\\\\back");
    expect(blocksFromText(stored)).toEqual([{ type: "paragraph", text: "- not\n- a list" }, { type: "paragraph", text: "> said" }, { type: "paragraph", text: "\\back" }]);
    expect(textFromDoc(docFromText(stored))).toBe(stored);
  });

  it("saves typed stars and underscores that would read as bold or italic as plain marks", () => {
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "**not bold** and _not italic_ and 2 * 3" }] }] };
    const saved = textFromDoc(doc);
    // A paragraph starting with "\\" gets one more, so the escape survives.
    expect(saved).toBe("\\\\*\\*not bold\\*\\* and \\_not italic\\_ and 2 \\* 3");
    expect(docFromText(saved)).toEqual(doc);
  });

  it("saves a typed paragraph starting '- ' as a paragraph", () => {
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "- just a dash" }] }] };
    expect(docFromText(textFromDoc(doc))).toEqual(doc);
  });

  it("keeps a partly bold link as one link", () => {
    const link = { type: "link", attrs: { href: "/x" } };
    expect(textFromDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a ", marks: [link] }, { type: "text", text: "b", marks: [{ type: "bold" }, link] }] }] })).toBe("[a **b**](/x)");
  });
});

describe("photos in the editor", () => {
  it("opens a photo as a photo node, and saves one (whatever its preview) as ![](media:id)", () => {
    const id = "0b9c3a3e-6a35-4d5e-9b1f-2f2a1c3d4e5f";
    expect(docFromText(`![](media:${id})`)).toEqual({ type: "doc", content: [{ type: "mediaImage", attrs: { media: id } }] });
    expect(textFromDoc({ type: "doc", content: [{ type: "mediaImage", attrs: { media: id, src: "/x.webp", alt: "Band" } }, { type: "mediaImage", attrs: { media: "nonsense" } }] })).toBe(`![](media:${id})`);
  });
});

describe("a link's address, as typed in the editor", () => {
  it("adds https:// to a web address, mailto: to an email address, and keeps places on the Site", () => {
    expect(linkAddress(" example.com/tickets ")).toBe("https://example.com/tickets");
    expect(linkAddress("https://example.com")).toBe("https://example.com");
    expect(linkAddress("news@example.com")).toBe("mailto:news@example.com");
    expect(linkAddress("/tour-dates")).toBe("/tour-dates");
    expect(linkAddress("#lyrics")).toBe("#lyrics");
  });

  it("refuses what can't be linked", () => {
    expect(linkAddress("")).toBeNull();
    expect(linkAddress("javascript:alert(1)")).toBeNull();
    expect(linkAddress("not an address")).toBeNull();
  });
});
