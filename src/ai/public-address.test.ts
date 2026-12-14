import { describe, expect, it } from "vitest";
import { isPublicIp, leadsToPublicAddresses, webAddressOf } from "./public-address";

describe("which addresses a reference site may be fetched from", () => {
  it.each(["93.184.215.14", "8.8.8.8", "2606:4700:4700::1111", "2a00:1450:4009:81f::200e"])("allows the public address %s", (address) => {
    expect(isPublicIp(address)).toBe(true);
  });

  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "fd00::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "64:ff9b::a00:1",
    "2002:a00:1::1",
    "not an address",
  ])("refuses %s", (address) => {
    expect(isPublicIp(address)).toBe(false);
  });

  it("takes only http(s) addresses that could be public web pages", () => {
    expect(webAddressOf(" https://www.example.com/band ")?.href).toBe("https://www.example.com/band");
    expect(webAddressOf("http://example.com")?.hostname).toBe("example.com");
    for (const text of [
      "example.com",
      "ftp://example.com",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@example.com",
      "http://localhost:3000",
      "http://admin.bandcms.localhost",
      "http://printer.local",
      "http://intranet",
      "http://127.0.0.1",
      "http://[::1]/",
      "http://169.254.169.254/latest",
    ]) {
      expect(webAddressOf(text), text).toBeNull();
    }
  });

  it("judges a name by every address it leads to", async () => {
    const lookup = (found: Record<string, string[]>) => async (host: string) => found[host] ?? [];
    const url = new URL("https://band.example/");
    expect(await leadsToPublicAddresses(url, lookup({ "band.example": ["93.184.215.14"] }))).toBe(true);
    expect(await leadsToPublicAddresses(url, lookup({ "band.example": ["93.184.215.14", "10.0.0.5"] }))).toBe(false);
    expect(await leadsToPublicAddresses(url, lookup({}))).toBe(false);
    expect(
      await leadsToPublicAddresses(url, async () => {
        throw new Error("ENOTFOUND");
      }),
    ).toBe(false);
    expect(await leadsToPublicAddresses(new URL("http://127.0.0.1/"), lookup({}))).toBe(false);
  });
});
