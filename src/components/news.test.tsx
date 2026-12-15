import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewsList, newsListComponent } from "./news";

const post = {
  id: "p1",
  title: "New single out",
  summary: "It's here.",
  author: "",
  publishedAt: new Date("2027-01-05T10:00:00Z"),
  tags: [],
  href: "/news/new-single-out",
  cover: { src: "/_media/cover.webp", srcSet: "", width: 1200, height: 800, alt: "", focus: null },
};

describe("News cards", () => {
  it("link only the heading, with the cover after it in source (shown above it by CSS order)", () => {
    const html = renderToStaticMarkup(
      <NewsList
        {...(newsListComponent.defaults as Parameters<typeof NewsList>[0])}
        layout="cards"
        data={{ posts: [post], basePath: "/news", total: 1, paging: { pageNumber: 1, pageCount: 1 } } as never}
      />,
    );
    const title = html.indexOf('class="c-news-list__title"');
    const cover = html.indexOf('class="c-news-list__cover"');
    expect(title).toBeGreaterThan(-1);
    expect(cover).toBeGreaterThan(title);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(newsListComponent.css).toMatch(/\.c-news-list__cover \{\s*order: -1;/);
  });
});
