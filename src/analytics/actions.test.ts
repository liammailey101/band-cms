import { describe, expect, it } from "vitest";
import { clickPing, socialLink, socialSource } from "./actions";

const POST = "0b6f1f0e-4a8e-4c51-9a55-3f0c8f6d2a11";

describe("Social post links (#190)", () => {
  it("are marked with the post and network, keeping the link's own query", () => {
    expect(socialLink("https://theundertones.com/news/hello?x=1", "facebook", POST)).toBe(`https://theundertones.com/news/hello?x=1&bc_social=facebook.${POST}`);
  });

  it("are read back from a page's query", () => {
    expect(socialSource(`x=1&bc_social=tiktok.${POST}`)).toEqual({ network: "tiktok", postId: POST });
    expect(socialSource(`bc_social=facebook.${POST.toUpperCase()}`)).toEqual({ network: "facebook", postId: POST });
  });

  it("are nothing when the marker is missing, made up or of an unknown network", () => {
    expect(socialSource("")).toBeNull();
    expect(socialSource("bc_social=facebook.not-a-post")).toBeNull();
    expect(socialSource(`bc_social=x.${POST}`)).toBeNull();
    expect(socialSource(`bc_social=${POST}`)).toBeNull();
  });
});

describe("click pings", () => {
  it("go to the Site's own count address for the action", () => {
    expect(clickPing("ticket-click")).toBe("/_count/ticket-click");
    expect(clickPing("listen-click")).toBe("/_count/listen-click");
  });
});
