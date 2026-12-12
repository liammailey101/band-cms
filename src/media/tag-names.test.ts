import { describe, expect, it } from "vitest";
import { matchTag, normaliseTag } from "./tag-names";

const existing = ["live shots", "press", "1979 tour", "rock and roll", "backstage"];

describe("tag names", () => {
  it("are kept lower case with single spaces", () => {
    expect(normaliseTag("  Live   Shots ")).toBe("live shots");
  });

  it("are the same tag when they differ only in case, spaces or punctuation", () => {
    expect(matchTag("Live Shots", existing)).toEqual({ kind: "same", tag: "live shots" });
    expect(matchTag("live-shots", existing)).toEqual({ kind: "same", tag: "live shots" });
    expect(matchTag("LIVESHOTS!", existing)).toEqual({ kind: "same", tag: "live shots" });
  });

  it("are close to a tag one plural, a typo or two, '&' for 'and', or one inside the other away", () => {
    expect(matchTag("live shot", existing)).toEqual({ kind: "close", tag: "live shots" });
    expect(matchTag("lvie shots", existing)).toEqual({ kind: "close", tag: "live shots" });
    expect(matchTag("rock & roll", existing)).toEqual({ kind: "close", tag: "rock and roll" });
    expect(matchTag("tour", existing)).toEqual({ kind: "close", tag: "1979 tour" });
    expect(matchTag("backstages", existing)).toEqual({ kind: "close", tag: "backstage" });
  });

  it("are new when nothing is near", () => {
    expect(matchTag("crowd", existing)).toBeNull();
    // Short words need to match more closely: "pres" is one off "press", but "pub" is not near anything.
    expect(matchTag("pub", existing)).toBeNull();
    expect(matchTag("art", existing)).toBeNull();
  });

  it("offer the nearest close tag, and treat numbers a digit apart as different", () => {
    expect(matchTag("live shot", ["live", "live shots"])).toEqual({ kind: "close", tag: "live shots" });
    expect(matchTag("1978", ["1979"])).toBeNull();
  });

  it("prefer a same tag over a close one", () => {
    expect(matchTag("Press", ["pres", "press"])).toEqual({ kind: "same", tag: "press" });
  });
});
