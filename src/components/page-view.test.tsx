import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageView } from "./page-view";

describe("PageView", () => {
  it("renders a Rich text Component's headings and paragraphs", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            {
              type: "rich-text",
              props: {
                blocks: [
                  { type: "heading", level: 1, text: "The Undertones" },
                  { type: "paragraph", text: "Teenage kicks so hard to beat." },
                ],
              },
            },
          ],
        }}
      />,
    );

    expect(html).toContain("<h1>The Undertones</h1>");
    expect(html).toContain("<p>Teenage kicks so hard to beat.</p>");
  });

  it("shows text containing HTML as text, never as markup", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            {
              type: "rich-text",
              props: { blocks: [{ type: "paragraph", text: "<script>alert(1)</script>" }] },
            },
          ],
        }}
      />,
    );

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("skips a Component type it does not know, and still renders the rest", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            { type: "no-such-component", props: {} },
            { type: "rich-text", props: { blocks: [{ type: "paragraph", text: "Still here" }] } },
          ],
        }}
      />,
    );

    expect(html).toContain("<p>Still here</p>");
  });
});
