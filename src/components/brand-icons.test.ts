import { siBandsintown, siInstagram } from "simple-icons";
import { describe, expect, it } from "vitest";
import { brandIconPath } from "./brand-icons";

describe("Brand icons", () => {
  it("show Bandsintown for bandsintown.com and its bnds.us short links", () => {
    expect(brandIconPath("https://www.bandsintown.com/a/1234-the-undertones")).toBe(siBandsintown.path);
    expect(brandIconPath("https://m.bandsintown.com/a/1234")).toBe(siBandsintown.path);
    expect(brandIconPath("https://bnds.us/abc123")).toBe(siBandsintown.path);
  });

  it("match the whole host, not a look-alike", () => {
    expect(brandIconPath("https://notbandsintown.com/a/1")).not.toBe(siBandsintown.path);
    expect(brandIconPath("https://bandsintown.com.example.net/a/1")).not.toBe(siBandsintown.path);
    expect(brandIconPath("https://instagram.com/theundertones")).toBe(siInstagram.path);
  });
});
