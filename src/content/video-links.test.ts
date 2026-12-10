import { describe, expect, it } from "vitest";
import { embedUrl, isVideoRef, parseVideoLink, watchUrl } from "./video-links";

describe("reading video links", () => {
  it("reads every common YouTube address", () => {
    const yt = { source: "youtube", ref: "dQw4w9WgXcQ" };
    for (const link of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=30",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "  https://www.youtube.com/live/dQw4w9WgXcQ  ",
    ]) {
      expect(parseVideoLink(link), link).toEqual(yt);
    }
  });

  it("reads Vimeo addresses, keeping an unlisted video's private hash", () => {
    expect(parseVideoLink("https://vimeo.com/76979871")).toEqual({ source: "vimeo", ref: "76979871" });
    expect(parseVideoLink("https://vimeo.com/channels/staffpicks/76979871")).toEqual({ source: "vimeo", ref: "76979871" });
    expect(parseVideoLink("https://vimeo.com/76979871/ab12cd34ef")).toEqual({ source: "vimeo", ref: "76979871/ab12cd34ef" });
    // A short word after the number is not a private hash.
    expect(parseVideoLink("https://vimeo.com/76979871/facade")).toEqual({ source: "vimeo", ref: "76979871" });
    expect(parseVideoLink("https://player.vimeo.com/video/76979871?h=AB12CD34EF")).toEqual({ source: "vimeo", ref: "76979871/ab12cd34ef" });
  });

  it("refuses anything that names no YouTube or Vimeo video", () => {
    for (const link of [
      "",
      "not a link",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/@band",
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "https://vimeo.com/about",
      "javascript:alert(1)",
      "ftp://youtu.be/dQw4w9WgXcQ",
    ]) {
      expect(parseVideoLink(link), link).toBeNull();
    }
  });

  it("checks refs posted back from the form", () => {
    expect(isVideoRef("youtube", "dQw4w9WgXcQ")).toBe(true);
    expect(isVideoRef("youtube", "dQw4w9WgXc\"")).toBe(false);
    expect(isVideoRef("vimeo", "76979871/ab12cd34ef")).toBe(true);
    expect(isVideoRef("vimeo", "76979871/<x>")).toBe(false);
  });

  it("embeds through the privacy-friendly players and links to the video's own page", () => {
    expect(embedUrl({ source: "youtube", ref: "dQw4w9WgXcQ" })).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
    expect(embedUrl({ source: "vimeo", ref: "76979871/ab12cd34ef" })).toBe("https://player.vimeo.com/video/76979871?dnt=1&h=ab12cd34ef");
    expect(watchUrl({ source: "vimeo", ref: "76979871" })).toBe("https://vimeo.com/76979871");
    expect(watchUrl({ source: "youtube", ref: "dQw4w9WgXcQ" })).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });
});
