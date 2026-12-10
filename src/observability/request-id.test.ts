import { describe, expect, it } from "vitest";
import { requestIdFrom } from "./request-id";

describe("requestIdFrom", () => {
  it("keeps a well-formed incoming request id, so ids carry across services", () => {
    expect(requestIdFrom("abc-123_DEF")).toBe("abc-123_DEF");
  });

  it.each([null, "", "has spaces", "x".repeat(129), "line\nbreak"])("makes a new id instead of %j", (incoming) => {
    const id = requestIdFrom(incoming);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
