import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhotoGallery, PhotoGalleryList, photoGalleryComponent, photoGalleryListComponent } from "./photo-galleries";
import { VideoGalleryList, videoGalleryListComponent } from "./video-galleries";

const image = (n: number) => ({ id: `m${n}`, kind: "image", title: `Photo ${n}`, alt: `Crowd shot ${n}`, width: 1200, height: 800, src: `/_media/${n}.webp`, srcSet: "", focus: null });

const photoGallery = (n: number) => ({ id: `g${n}`, title: `Gallery ${n}`, date: "2026-05-01", photoCount: 3, href: `/photos/gallery-${n}`, cover: image(n), previews: [] });
const videoGallery = (n: number) => ({ id: `v${n}`, title: `Videos ${n}`, date: "2026-05-01", description: "", videoCount: 2, href: `/videos/videos-${n}`, cover: image(n), still: null, previews: [] });

const paged = (pageNumber: number) => ({ basePath: "/photos", paging: { pageNumber, pageCount: 2 } });

describe("Gallery lists: the newest gallery as a feature", () => {
  it("leads the first page of photo galleries with the first one, across the whole row, when set to", () => {
    const props = { ...(photoGalleryListComponent.defaults as Parameters<typeof PhotoGalleryList>[0]), featureFirst: true };
    const first = renderToStaticMarkup(<PhotoGalleryList {...props} data={{ galleries: [photoGallery(1), photoGallery(2)], ...paged(1) } as never} />);
    expect(first.match(/c-photo-gallery-list__item--feature/g)).toHaveLength(1);
    expect(first.indexOf("c-photo-gallery-list__item--feature")).toBeLessThan(first.indexOf("Gallery 1"));
    const second = renderToStaticMarkup(<PhotoGalleryList {...props} data={{ galleries: [photoGallery(3)], ...paged(2) } as never} />);
    expect(second).not.toContain("__item--feature");
    expect(photoGalleryListComponent.css).toMatch(/\.c-photo-gallery-list__item--feature \{\s*grid-column: 1 \/ -1;/);
  });

  it("does the same for video galleries, and is off by default", () => {
    const defaults = videoGalleryListComponent.defaults as Parameters<typeof VideoGalleryList>[0];
    expect(defaults.featureFirst).toBe(false);
    const html = renderToStaticMarkup(<VideoGalleryList {...defaults} featureFirst data={{ galleries: [videoGallery(1), videoGallery(2)], ...paged(1) } as never} />);
    expect(html.match(/c-video-gallery-list__item--feature/g)).toHaveLength(1);
    expect(renderToStaticMarkup(<VideoGalleryList {...defaults} data={{ galleries: [videoGallery(1)], ...paged(1) } as never} />)).not.toContain("--feature");
  });
});

describe("Gallery lists as a list", () => {
  it("can show galleries one to a row", () => {
    const defaults = videoGalleryListComponent.defaults as Parameters<typeof VideoGalleryList>[0];
    const html = renderToStaticMarkup(<VideoGalleryList {...defaults} layout="list" data={{ galleries: [videoGallery(1)], ...paged(1) } as never} />);
    expect(html).toContain("c-video-gallery-list--list");
    expect(videoGalleryListComponent.css).toMatch(/\.c-video-gallery-list--list \.c-video-gallery-list__items \{\s*grid-template-columns: 1fr;/);
  });
});

describe("Photo gallery carousel (WAI-ARIA APG carousel)", () => {
  const props = { ...(photoGalleryComponent.defaults as Parameters<typeof PhotoGallery>[0]), layout: "carousel" as const };
  const data = { id: "g1", title: "Live in Derry", photos: [1, 2, 3].map((n) => ({ image: image(n), caption: "", credit: "" })) };

  it("is a carousel region whose slides are named N of M, and never moves by itself (so needs no pause button)", () => {
    const html = renderToStaticMarkup(<PhotoGallery {...props} data={data as never} />);
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html.match(/role="group" aria-roledescription="slide"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="2 of 3"');
    // The slide already says where it is: its link doesn't say it again.
    expect(html).not.toContain("Open photo 2 of 3 larger");
    expect(html).toContain("Open larger");
    expect(photoGalleryComponent.css).not.toMatch(/animation|@keyframes/);
  });

  it("keeps each slide's visually hidden label inside the scroller, so the Page doesn't scroll sideways", () => {
    expect(photoGalleryComponent.css).toMatch(/\.c-photo-gallery--carousel \.c-photo-gallery__item \{[^}]*position: relative;/);
  });

  it("leaves other layouts as plain lists", () => {
    const html = renderToStaticMarkup(<PhotoGallery {...props} layout="grid" data={data as never} />);
    expect(html).not.toContain("aria-roledescription");
  });
});
