import { describe, expect, it } from "vitest";
import { followInPlace } from "./keep-playing";

const here = { origin: "https://undertones.example", pathname: "/news", search: "" };
const link = (href: string, attributes: { target?: string; download?: boolean } = {}) => ({
  href: new URL(href, "https://undertones.example/news").href,
  target: attributes.target ?? "",
  hasAttribute: (name: string) => name === "download" && !!attributes.download,
});

describe("following Site links in place while audio plays", () => {
  it("follows links to the Site's other Pages, with their query and #part", () => {
    expect(followInPlace(link("/tour"), here)).toBe("/tour");
    expect(followInPlace(link("/gigs/archive?year=1979#top"), here)).toBe("/gigs/archive?year=1979#top");
    expect(followInPlace(link("/news?page=2"), here)).toBe("/news?page=2");
    expect(followInPlace(link("/tour", { target: "_self" }), here)).toBe("/tour");
  });

  it("leaves other sites, new windows, downloads, /_ addresses and same-page #links to the browser", () => {
    expect(followInPlace(link("https://shop.example/lp"), here)).toBeNull();
    expect(followInPlace(link("/tour", { target: "_blank" }), here)).toBeNull();
    expect(followInPlace(link("/press-kit.zip", { download: true }), here)).toBeNull();
    expect(followInPlace(link("/_fans/sign-out"), here)).toBeNull();
    expect(followInPlace(link("/_media/x/original"), here)).toBeNull();
    expect(followInPlace(link("#latest"), here)).toBeNull();
  });
});
