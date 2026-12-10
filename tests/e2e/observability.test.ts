import { describe, expect, it } from "vitest";
import { platformDomain, send } from "./http";

describe("request ids", () => {
  it("gives every response an x-request-id", async () => {
    const res = await send(`undertones.${platformDomain}`, "/");

    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a well-formed incoming request id so a request can be followed across services", async () => {
    const res = await send(`admin.${platformDomain}`, "/midnight-mango/sign-in", {
      headers: { "x-request-id": "trace-abc-123" },
    });

    expect(res.headers["x-request-id"]).toBe("trace-abc-123");
  });
});
