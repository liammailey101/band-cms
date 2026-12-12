import { describe, expect, it } from "vitest";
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
