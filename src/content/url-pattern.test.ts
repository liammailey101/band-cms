import { describe, expect, it } from "vitest";
import { fillUrlPattern, matchFitsDate, matchUrlPattern, parseUrlPattern } from "./url-pattern";

describe("Detail layout URL patterns", () => {
  it("tidies what Designers type", () => {
    expect(parseUrlPattern("news/{slug}/")).toBe("/news/{slug}");
    expect(parseUrlPattern("/News/{year}/{month}/{slug}")).toBe("/news/{year}/{month}/{slug}");
    expect(parseUrlPattern("{slug}")).toBe("/{slug}");
  });

  it.each(["news", "news/{slug}/{slug}", "news/{month}/{slug}", "news/{id}", "news/a_b/{slug}", "", "news//{slug}"])(
    "refuses %j",
    (input) => {
      expect(() => parseUrlPattern(input)).toThrow(expect.objectContaining({ code: "pattern-invalid", field: "slug" }));
    },
  );

  it("keeps dates out of the patterns of Songs, which have none", () => {
    expect(parseUrlPattern("music/songs/{slug}", { contentType: "song" })).toBe("/music/songs/{slug}");
    expect(() => parseUrlPattern("songs/{year}/{slug}", { contentType: "song" })).toThrow(expect.objectContaining({ code: "pattern-invalid" }));
    expect(fillUrlPattern("/music/songs/{slug}", { slug: "jimmy-jimmy" })).toBe("/music/songs/jimmy-jimmy");
  });

  it("matches paths and fills them in, with dates in UK time", () => {
    expect(matchUrlPattern("/news/{slug}", "/news/new-album")).toEqual({ slug: "new-album" });
    expect(matchUrlPattern("/news/{slug}", "/news/new-album/more")).toBeNull();
    expect(matchUrlPattern("/news/{slug}", "/gigs/new-album")).toBeNull();
    expect(matchUrlPattern("/news/{year}/{slug}", "/news/26/new-album")).toBeNull();
    const match = matchUrlPattern("/news/{year}/{month}/{slug}", "/news/2026/07/new-album")!;
    expect(match).toEqual({ slug: "new-album", year: "2026", month: "07" });

    const date = new Date("2026-06-30T23:30:00Z"); // 1 July in the UK
    expect(matchFitsDate(match, date)).toBe(true);
    expect(matchFitsDate({ slug: "x", year: "2025" }, date)).toBe(false);
    expect(fillUrlPattern("/news/{year}/{month}/{slug}", { slug: "new-album", date })).toBe("/news/2026/07/new-album");
  });
});
