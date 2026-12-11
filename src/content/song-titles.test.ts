import { describe, expect, it } from "vitest";
import { songKey } from "./song-titles";

describe("matching tracks to Songs by title", () => {
  it("ignores case, punctuation, accents and a version note in brackets at the end", () => {
    expect(songKey("Teenage Kicks")).toBe("teenage kicks");
    expect(songKey("  teenage   KICKS ")).toBe("teenage kicks");
    expect(songKey("Teenage Kicks (Live at the Ulster Hall)")).toBe("teenage kicks");
    expect(songKey("Teenage Kicks [2009 remaster]")).toBe("teenage kicks");
    expect(songKey("Teenage Kicks (Live) [Remaster]")).toBe("teenage kicks");
    expect(songKey("Here Comes the Summer!")).toBe("here comes the summer");
    expect(songKey("You've Got My Number (Why Don't You Use It!)")).toBe("you ve got my number");
    expect(songKey("Rock & Roll")).toBe(songKey("Rock and Roll"));
    expect(songKey("Café")).toBe("cafe");
  });

  it("keeps brackets that are not at the end, or that are the whole title", () => {
    expect(songKey("(She's a) Runaround")).toBe("she s a runaround");
    expect(songKey("(Intro)")).toBe("intro");
  });

  it("matches nothing for a title with no letters or digits", () => {
    expect(songKey("…")).toBeNull();
    expect(songKey("()")).toBeNull();
  });
});
