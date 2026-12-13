import { describe, expect, it } from "vitest";
import { makeMetaGateway, metaGateway } from "./meta";
import { SocialNetworkError } from "./network-error";

describe("the Meta gateway", () => {
  it("sends Staff to Facebook asking for what posting needs", () => {
    const url = new URL(makeMetaGateway("app-1", "secret").authorizeUrl({ state: "s1", redirectUri: "https://admin.test/_social/meta/callback" }));
    expect(url.origin).toBe("https://www.facebook.com");
    expect(url.searchParams.get("state")).toBe("s1");
    expect(url.searchParams.get("scope")).toContain("instagram_content_publish");
    expect(url.searchParams.get("scope")).toContain("pages_manage_posts");
  });

  it("swaps the code for a long-lived token and lists the Pages with their Instagram accounts", async () => {
    const asked: string[] = [];
    const answers: Record<string, unknown> = {
      code: { access_token: "short" },
      fb_exchange_token: { access_token: "long" },
      accounts: { data: [{ id: "p1", name: "The Undertones", access_token: "pt1", instagram_business_account: { id: "ig1", username: "theundertones" } }, { id: "p2", name: "Other", access_token: "pt2" }] },
    };
    const fetcher = (async (input: string) => {
      asked.push(input);
      const key = input.includes("/me/accounts") ? "accounts" : input.includes("fb_exchange_token") ? "fb_exchange_token" : "code";
      return new Response(JSON.stringify(answers[key]), { status: 200 });
    }) as unknown as typeof fetch;
    const pages = await makeMetaGateway("app-1", "secret", fetcher).pagesFor({ code: "c1", redirectUri: "https://admin.test/cb" });
    expect(pages).toEqual([
      { id: "p1", name: "The Undertones", accessToken: "pt1", instagram: { id: "ig1", username: "theundertones" } },
      { id: "p2", name: "Other", accessToken: "pt2", instagram: null },
    ]);
    expect(asked[2]).toContain("access_token=long");
  });

  it("calls an expired or revoked token an auth failure, and Meta being down unavailable", async () => {
    const answer = (status: number, body: object) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    await expect(makeMetaGateway("a", "s", answer(400, { error: { code: 190, message: "expired" } })).pagesFor({ code: "c", redirectUri: "r" })).rejects.toMatchObject({ reason: "auth" });
    await expect(makeMetaGateway("a", "s", answer(503, { error: { code: 2, message: "down" } })).pagesFor({ code: "c", redirectUri: "r" })).rejects.toBeInstanceOf(SocialNetworkError);
    await expect(makeMetaGateway("a", "s", answer(503, {})).pagesFor({ code: "c", redirectUri: "r" })).rejects.toMatchObject({ reason: "unavailable" });
  });

  it("is off until the Meta app is set up", () => {
    delete process.env.META_APP_ID;
    expect(metaGateway()).toBeNull();
  });
});
