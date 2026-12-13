import { describe, expect, it } from "vitest";
import type { TikTokChoices } from "../db/schema";
import { SocialNetworkError } from "./network-error";
import { makeTikTokGateway, photoTitle, tiktokChoicesProblem, tiktokGateway, videoChunks, type CreatorInfo } from "./tiktok";

type Call = { url: string; init: RequestInit };

function recording(answer: (url: string) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body } = answer(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

const choices: TikTokChoices = { privacyLevel: "SELF_ONLY", allowComment: true, allowDuet: false, allowStitch: true, yourBrand: true, brandedContent: false };
const MB = 1024 * 1024;

describe("the TikTok gateway", () => {
  it("sends Staff to TikTok asking to know who they are and to post for them", () => {
    const url = new URL(makeTikTokGateway("key-1", "secret").authorizeUrl({ state: "s1", redirectUri: "https://admin.test/_social/tiktok/callback" }));
    expect(url.origin + url.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(url.searchParams.get("client_key")).toBe("key-1");
    expect(url.searchParams.get("state")).toBe("s1");
    expect(url.searchParams.get("scope")).toBe("user.info.basic,video.publish");
  });

  it("swaps the code for tokens, and refreshes them", async () => {
    const { calls, fetcher } = recording(() => ({ body: { open_id: "o1", access_token: "at", refresh_token: "rt", expires_in: 86400, refresh_expires_in: 31536000, token_type: "Bearer" } }));
    const gateway = makeTikTokGateway("key-1", "secret", fetcher);
    const got = await gateway.exchangeCode({ code: "c1", redirectUri: "https://admin.test/cb" });
    expect(got).toMatchObject({ openId: "o1", accessToken: "at", refreshToken: "rt" });
    expect(got.expiresAt.getTime() - Date.now()).toBeGreaterThan(86000 * 1000);
    expect(String(calls[0].init.body)).toContain("grant_type=authorization_code");
    await gateway.refresh("rt");
    expect(String(calls[1].init.body)).toContain("grant_type=refresh_token");
    expect(String(calls[1].init.body)).toContain("refresh_token=rt");
  });

  it("reads the account's creator info", async () => {
    const { fetcher } = recording(() => ({
      body: {
        data: { creator_username: "theundertones", creator_nickname: "The Undertones", privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment_disabled: false, duet_disabled: true, stitch_disabled: false, max_video_post_duration_sec: 600 },
        error: { code: "ok", message: "" },
      },
    }));
    expect(await makeTikTokGateway("k", "s", fetcher).creatorInfo("at")).toEqual({
      username: "theundertones",
      nickname: "The Undertones",
      privacyLevels: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
      commentDisabled: false,
      duetDisabled: true,
      stitchDisabled: false,
      maxVideoSeconds: 600,
    });
  });

  it("calls a bad token an auth failure, a daily cap a refusal in TikTok's words, and TikTok being down unavailable", async () => {
    const answer = (status: number, body: object) => makeTikTokGateway("k", "s", recording(() => ({ status, body })).fetcher);
    await expect(answer(401, { error: { code: "access_token_invalid", message: "expired" } }).creatorInfo("at")).rejects.toMatchObject({ reason: "auth" });
    await expect(answer(200, { error: { code: "spam_risk_too_many_posts", message: "daily cap" } }).creatorInfo("at")).rejects.toMatchObject({ reason: "refused", message: "TikTok: daily cap (spam_risk_too_many_posts)" });
    await expect(answer(503, {}).creatorInfo("at")).rejects.toMatchObject({ reason: "unavailable" });
    await expect(answer(400, { error: "invalid_grant", error_description: "refresh token expired" }).refresh("rt")).rejects.toBeInstanceOf(SocialNetworkError);
    await expect(answer(400, { error: "invalid_grant", error_description: "refresh token expired" }).refresh("rt")).rejects.toMatchObject({ reason: "auth" });
  });

  it("posts a photo by its address, with the poster's choices", async () => {
    const { calls, fetcher } = recording(() => ({ body: { data: { publish_id: "p1" }, error: { code: "ok" } } }));
    const sent = await makeTikTokGateway("k", "s", fetcher).postPhoto({ token: "at", text: "New album out now\n\nListen on the site.", choices, imageUrl: "https://undertones.bandcms.test/_media/m1/social.jpg" });
    expect(sent).toEqual({ publishId: "p1" });
    expect(calls[0].url).toBe("https://open.tiktokapis.com/v2/post/publish/content/init/");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      media_type: "PHOTO",
      post_mode: "DIRECT_POST",
      post_info: { title: "New album out now", description: "New album out now\n\nListen on the site.", privacy_level: "SELF_ONLY", disable_comment: false, brand_organic_toggle: true, brand_content_toggle: false },
      source_info: { source: "PULL_FROM_URL", photo_images: ["https://undertones.bandcms.test/_media/m1/social.jpg"], photo_cover_index: 0 },
    });
  });

  it("uploads a video in the pieces TikTok takes", async () => {
    const { calls, fetcher } = recording((url) => ({ body: url.includes("/init/") ? { data: { publish_id: "v1", upload_url: "https://upload.tiktok.test/u1" }, error: { code: "ok" } } : {} }));
    const video = new Uint8Array(25 * MB);
    await makeTikTokGateway("k", "s", fetcher).postVideo({ token: "at", text: "Live at the Ulster Hall", choices, video, contentType: "video/mp4" });
    const init = JSON.parse(String(calls[0].init.body));
    expect(init.post_info).toMatchObject({ title: "Live at the Ulster Hall", disable_duet: true, disable_stitch: false });
    expect(init.source_info).toEqual({ source: "FILE_UPLOAD", video_size: 25 * MB, chunk_size: 10 * MB, total_chunk_count: 2 });
    const ranges = calls.slice(1).map((c) => (c.init.headers as Record<string, string>)["content-range"]);
    expect(ranges).toEqual([`bytes 0-${10 * MB - 1}/${25 * MB}`, `bytes ${10 * MB}-${25 * MB - 1}/${25 * MB}`]);
  });

  it("is off until the TikTok app is set up", () => {
    delete process.env.TIKTOK_CLIENT_KEY;
    expect(tiktokGateway()).toBeNull();
  });
});

describe("TikTok's posting rules", () => {
  const creator: CreatorInfo = { username: "u", nickname: "n", privacyLevels: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], commentDisabled: false, duetDisabled: false, stitchDisabled: false, maxVideoSeconds: 600 };

  it("needs a privacy level the account offers, and branded content that isn't private", () => {
    expect(tiktokChoicesProblem(null, creator)).toBe("social-tiktok-privacy-missing");
    expect(tiktokChoicesProblem({ ...choices, privacyLevel: "" }, creator)).toBe("social-tiktok-privacy-missing");
    expect(tiktokChoicesProblem({ ...choices, privacyLevel: "FOLLOWER_OF_CREATOR" }, creator)).toBe("social-tiktok-privacy-missing");
    expect(tiktokChoicesProblem({ ...choices, brandedContent: true }, creator)).toBe("social-tiktok-branded-private");
    expect(tiktokChoicesProblem({ ...choices, privacyLevel: "PUBLIC_TO_EVERYONE", brandedContent: true }, creator)).toBeNull();
  });

  it("cuts a video into pieces of 10 MB, the last taking the rest, and a small one into one piece", () => {
    expect(videoChunks(3 * MB)).toEqual([{ start: 0, end: 3 * MB }]);
    expect(videoChunks(25 * MB)).toEqual([{ start: 0, end: 10 * MB }, { start: 10 * MB, end: 25 * MB }]);
  });

  it("titles a photo post with the text's first line, within TikTok's 90", () => {
    expect(photoTitle("\nHello\nthere")).toBe("Hello");
    expect(photoTitle("x".repeat(100))).toHaveLength(90);
  });
});
