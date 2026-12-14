import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageView } from "./page-view";
import { componentRegistry, mediaIdsOf } from "./registry";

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

describe("the Image Component", () => {
  const photo = {
    id: "8f0e3c1a-5b8f-4b6e-9d3a-2a1b0c9d8e7f",
    kind: "image" as const,
    title: "Stage",
    alt: "The band on stage",
    width: 1200,
    height: 800,
    src: "/_media/8f0e3c1a-5b8f-4b6e-9d3a-2a1b0c9d8e7f/w1200.webp",
    srcSet: "/_media/8f0e3c1a-5b8f-4b6e-9d3a-2a1b0c9d8e7f/w320.webp 320w, /_media/8f0e3c1a-5b8f-4b6e-9d3a-2a1b0c9d8e7f/w1200.webp 1200w",
    caption: "",
    credit: "",
    focus: "20% 75%",
  };
  const page = (image: string) => ({
    title: "Gallery",
    components: [{ type: "image", props: { image, caption: "Encore", width: "wide" } }],
  });

  it("shows the library image with its alt text, resized copies and caption", () => {
    const html = renderToStaticMarkup(<PageView page={page(photo.id)} media={(id) => (id === photo.id ? photo : null)} />);

    expect(html).toContain('<figure class="c-image c-image--wide">');
    expect(html).toContain('alt="The band on stage"');
    expect(html).toContain(`srcSet="${photo.srcSet}"`);
    // The focal point keeps the important part in view where Site CSS crops the image.
    expect(html).toContain("--bc-focus:20% 75%");
    expect(html).toContain('width="1200" height="800"');
    expect(html).toContain("<figcaption>Encore</figcaption>");
  });

  it("shows nothing when the image is gone or belongs to another Artist", () => {
    const empty = '<a class="bc-skip-link" href="#main">Skip to content</a><main id="main"></main>';
    expect(renderToStaticMarkup(<PageView page={page(photo.id)} />)).toBe(empty);
    expect(renderToStaticMarkup(<PageView page={page("")} />)).toBe(empty);
  });

  it("finds the media a Page refers to", () => {
    expect(mediaIdsOf(page(photo.id))).toEqual([photo.id]);
    expect(mediaIdsOf(page(""))).toEqual([]);
  });

  it("marks each Component's own outermost element for aiming, adding no wrapper, so the Page's CSS applies as for visitors", () => {
    const page = {
      title: "Home",
      components: [
        { id: "a1", type: "section", props: { heading: "Tour", background: "surface", width: "wide" } },
        { id: "b2", type: "rich-text", props: { blocks: [{ type: "paragraph", text: "Hello" }] }, parent: 0, slot: 0 },
      ],
    };
    const plain = renderToStaticMarkup(<PageView page={page} />);
    const aimed = renderToStaticMarkup(<PageView page={page} aim />);

    expect(aimed).toMatch(/<section[^>]*data-bc-aim="a1"/);
    expect(aimed).toMatch(/data-bc-aim="b2"/);
    expect(aimed.replace(/ data-bc-aim="[^"]*"/g, "")).toBe(plain);
    expect(plain).not.toContain("data-bc-aim");
  });

  it("can call every Component's render as a plain function, as the aiming preview does", () => {
    for (const definition of componentRegistry.all()) {
      const render = definition.render as unknown as { constructor: { name: string }; $$typeof?: symbol };
      expect(typeof render, definition.type).toBe("function");
      expect(render.constructor.name, `${definition.type} render must not be async`).not.toBe("AsyncFunction");
      expect(render.$$typeof, `${definition.type} render must not be client code itself`).toBeUndefined();
    }
  });
});
