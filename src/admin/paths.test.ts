import { describe, expect, it } from "vitest";
import { siteAddress } from "./paths";

describe("siteAddress", () => {
  it("is the Site's free address, on the same scheme and port as the admin", () => {
    expect(siteAddress("http://admin.bandcms.localhost:3000", "undertones", "bandcms.localhost")).toBe(
      "http://undertones.bandcms.localhost:3000/",
    );
    expect(siteAddress("https://admin.bandcms.com", "undertones", "bandcms.com")).toBe("https://undertones.bandcms.com/");
  });
});
