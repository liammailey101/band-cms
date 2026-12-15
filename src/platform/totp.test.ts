import { describe, expect, it } from "vitest";
import { groupedSecret, matchTotp, newTotpSecret, totpCode, totpStep, totpUri } from "./totp";

// RFC 6238 appendix B, SHA-1: the ASCII key "12345678901234567890", last 6 digits.
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("authenticator codes", () => {
  it("matches the RFC 6238 test values", () => {
    expect(totpCode(RFC_SECRET, totpStep(new Date(59_000)))).toBe("287082");
    expect(totpCode(RFC_SECRET, totpStep(new Date(1_111_111_109_000)))).toBe("081804");
    expect(totpCode(RFC_SECRET, totpStep(new Date(2_000_000_000_000)))).toBe("279037");
  });

  it("accepts the code from one step either side, and gives the step it matched", () => {
    const now = new Date(1_111_111_109_000);
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now)).toBeNull();
  });

  it("never accepts a code for a step already used", () => {
    const now = new Date(1_111_111_109_000);
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step)).toBeNull();
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now, step)).toBe(step + 1);
  });

  it("ignores spaces and refuses anything that isn't six digits", () => {
    const now = new Date(1_111_111_109_000);
    expect(matchTotp(RFC_SECRET, "081 804", now)).not.toBeNull();
    expect(matchTotp(RFC_SECRET, "81804", now)).toBeNull();
    expect(matchTotp(RFC_SECRET, "abcdef", now)).toBeNull();
  });

  it("makes new 32-character base32 secrets and an otpauth address for them", () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(newTotpSecret()).not.toBe(secret);
    expect(totpUri(secret, "ll@bandcms.test")).toBe(
      `otpauth://totp/Band%20CMS%20Platform%3All%40bandcms.test?secret=${secret}&issuer=Band%20CMS%20Platform&algorithm=SHA1&digits=6&period=30`,
    );
    expect(groupedSecret("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });
});
