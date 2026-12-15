import { describe, expect, it } from "vitest";
import { isPlusFeature, suggestedFeatures } from "./site-features";

describe("suggestedFeatures", () => {
  it("gives a new Artist with no Content what the purpose usually needs", () => {
    expect(suggestedFeatures("touring", {})).toEqual(["news", "gigs", "photos", "about", "mailing-list"]);
  });

  it("ticks Content the Artist already has, even when the purpose would not", () => {
    expect(suggestedFeatures("touring", { gigs: 200, songs: 12 })).toContain("songs");
  });

  it("leaves out a Content feature the Artist has nothing for, once it has some Content", () => {
    const ticked = suggestedFeatures("official-site", { gigs: 200 });
    expect(ticked).toContain("gigs");
    expect(ticked).not.toContain("news");
    expect(ticked).toContain("about");
  });

  it("never pre-ticks Plus features", () => {
    expect(suggestedFeatures("official-site", { news: 3 }).some(isPlusFeature)).toBe(false);
  });
});
