import type { WorkspaceErrorCode } from "../admin/workspace-error";
import type { TikTokChoices } from "../db/schema";
import { SocialNetworkError } from "./network-error";

/**
 * What Band CMS needs from TikTok (Login Kit and the Content Posting API's
 * direct post), so the rest of the app and its tests never call TikTok
 * directly. `tiktokGateway()` is the real one, or null until
 * TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET are set. Tokens never reach logs.
 *
 * TikTok's rules for direct posting shape the rest: the account's creator
 * info is read when the post screen is shown and again before posting; the
 * poster picks who can see it (no default), which interactions to allow
 * (none by default) and whether it is commercial content. Until TikTok
 * audits the app, it only posts to private accounts as "only me".
 * Photos go by URL (TikTok fetches them from the Site, whose domain must be
 * verified with TikTok); videos are uploaded from media storage.
 */

const OPEN_API = "https://open.tiktokapis.com/v2";
/** What Band CMS asks the band to allow: who they are, and posting for them. */
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish"];
/** A photo post's title: TikTok's limit is 90; the rest of the text goes in its description. */
export const TIKTOK_PHOTO_TITLE_LIMIT = 90;
/** TikTok takes a video in pieces of 5 to 64 MB (the last up to 128 MB); one piece when smaller. */
const CHUNK_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
/** Creator info is read while an admin screen renders, so it gets less time. */
const CREATOR_TIMEOUT_MS = 5_000;

export const PRIVACY_NAMES: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends (followers they follow back)",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

export type TikTokTokens = { openId: string; accessToken: string; refreshToken: string; expiresAt: Date; refreshExpiresAt: Date };

export type CreatorInfo = {
  username: string;
  nickname: string;
  privacyLevels: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoSeconds: number;
};

export type TikTokPost = { token: string; text: string; choices: TikTokChoices };

export type TikTokGateway = {
  authorizeUrl(input: { state: string; redirectUri: string }): string;
  exchangeCode(input: { code: string; redirectUri: string }): Promise<TikTokTokens>;
  refresh(refreshToken: string): Promise<TikTokTokens>;
  /** The account as it is now; throws `refused` with TikTok's words when it can't post right now (daily cap, banned). */
  creatorInfo(token: string): Promise<CreatorInfo>;
  postPhoto(input: TikTokPost & { imageUrl: string }): Promise<{ publishId: string }>;
  postVideo(input: TikTokPost & { video: Uint8Array; contentType: string }): Promise<{ publishId: string }>;
};

type Envelope<T> = { data?: T; error?: { code?: string; message?: string } };

/** Error codes that mean the token is no good, so Staff must connect again. */
const AUTH_CODES = new Set(["access_token_invalid", "scope_not_authorized", "invalid_grant"]);

async function call<T>(fetcher: typeof fetch, url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new SocialNetworkError("unavailable", error instanceof Error ? error.message : "network error");
  }
  const body = (await response.json().catch(() => ({}))) as Envelope<T> & { error_description?: string } & T;
  // The token endpoint answers flat ({ access_token, ... } or { error, error_description }); the others in an envelope.
  const code = typeof body.error === "string" ? body.error : body.error?.code;
  if (response.ok && (code === undefined || code === "ok")) return (body.data ?? body) as T;
  const message = (typeof body.error === "string" ? body.error_description : body.error?.message) || `HTTP ${response.status}`;
  const reason = response.status === 401 || (code && AUTH_CODES.has(code)) ? "auth" : response.status >= 500 || response.status === 429 ? "unavailable" : "refused";
  throw new SocialNetworkError(reason, `TikTok: ${message}${code ? ` (${code})` : ""}`);
}

const json = (token: string, body: unknown): RequestInit => ({
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
  body: JSON.stringify(body),
});

type TokenAnswer = { open_id: string; access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number };

function tokens(answer: TokenAnswer, now = Date.now()): TikTokTokens {
  return {
    openId: answer.open_id,
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token,
    expiresAt: new Date(now + answer.expires_in * 1000),
    refreshExpiresAt: new Date(now + answer.refresh_expires_in * 1000),
  };
}

/** How a video is cut into the pieces TikTok takes: every piece CHUNK_BYTES, the last one taking what is left over. */
export function videoChunks(size: number): { start: number; end: number }[] {
  const count = Math.max(1, Math.floor(size / CHUNK_BYTES));
  return Array.from({ length: count }, (_, i) => ({ start: i * CHUNK_BYTES, end: i === count - 1 ? size : (i + 1) * CHUNK_BYTES }));
}

/** A photo post's title and description from one text: the first line as the title (up to 90), all of it as the description. */
export function photoTitle(text: string) {
  const first = text.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  return first.length > TIKTOK_PHOTO_TITLE_LIMIT ? `${first.slice(0, TIKTOK_PHOTO_TITLE_LIMIT - 1).trimEnd()}…` : first;
}

function postInfo(choices: TikTokChoices) {
  return {
    privacy_level: choices.privacyLevel,
    disable_comment: !choices.allowComment,
    brand_organic_toggle: choices.yourBrand,
    brand_content_toggle: choices.brandedContent,
  };
}

export function makeTikTokGateway(clientKey: string, clientSecret: string, fetcher: typeof fetch = fetch): TikTokGateway {
  const tokenCall = (params: Record<string, string>) =>
    call<TokenAnswer>(fetcher, `${OPEN_API}/oauth/token/`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: clientKey, client_secret: clientSecret, ...params }),
    });
  return {
    authorizeUrl({ state, redirectUri }) {
      const query = new URLSearchParams({ client_key: clientKey, response_type: "code", scope: TIKTOK_SCOPES.join(","), redirect_uri: redirectUri, state });
      return `https://www.tiktok.com/v2/auth/authorize/?${query}`;
    },
    async exchangeCode({ code, redirectUri }) {
      return tokens(await tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirectUri }));
    },
    async refresh(refreshToken) {
      return tokens(await tokenCall({ grant_type: "refresh_token", refresh_token: refreshToken }));
    },
    async creatorInfo(token) {
      const data = await call<{
        creator_username: string;
        creator_nickname: string;
        privacy_level_options: string[];
        comment_disabled: boolean;
        duet_disabled: boolean;
        stitch_disabled: boolean;
        max_video_post_duration_sec: number;
      }>(fetcher, `${OPEN_API}/post/publish/creator_info/query/`, json(token, {}), CREATOR_TIMEOUT_MS);
      return {
        username: data.creator_username,
        nickname: data.creator_nickname,
        privacyLevels: data.privacy_level_options ?? [],
        commentDisabled: data.comment_disabled === true,
        duetDisabled: data.duet_disabled === true,
        stitchDisabled: data.stitch_disabled === true,
        maxVideoSeconds: data.max_video_post_duration_sec ?? 0,
      };
    },
    async postPhoto({ token, text, choices, imageUrl }) {
      const data = await call<{ publish_id: string }>(
        fetcher,
        `${OPEN_API}/post/publish/content/init/`,
        json(token, {
          media_type: "PHOTO",
          post_mode: "DIRECT_POST",
          post_info: { title: photoTitle(text), description: text, ...postInfo(choices) },
          source_info: { source: "PULL_FROM_URL", photo_images: [imageUrl], photo_cover_index: 0 },
        }),
      );
      return { publishId: data.publish_id };
    },
    async postVideo({ token, text, choices, video, contentType }) {
      const chunks = videoChunks(video.length);
      const data = await call<{ publish_id: string; upload_url: string }>(
        fetcher,
        `${OPEN_API}/post/publish/video/init/`,
        json(token, {
          post_info: { title: text, disable_duet: !choices.allowDuet, disable_stitch: !choices.allowStitch, ...postInfo(choices) },
          source_info: { source: "FILE_UPLOAD", video_size: video.length, chunk_size: chunks[0].end - chunks[0].start, total_chunk_count: chunks.length },
        }),
      );
      for (const { start, end } of chunks) {
        let response: Response;
        try {
          response = await fetcher(data.upload_url, {
            method: "PUT",
            headers: { "content-type": contentType, "content-length": String(end - start), "content-range": `bytes ${start}-${end - 1}/${video.length}` },
            body: new Blob([video.slice(start, end)]),
            signal: AbortSignal.timeout(5 * TIMEOUT_MS),
          });
        } catch (error) {
          throw new SocialNetworkError("unavailable", error instanceof Error ? error.message : "network error");
        }
        if (!response.ok) throw new SocialNetworkError(response.status >= 500 ? "unavailable" : "refused", `TikTok upload: HTTP ${response.status}`);
      }
      return { publishId: data.publish_id };
    },
  };
}

/** The real gateway, or null when TikTok isn't set up (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET). */
export function tiktokGateway(): TikTokGateway | null {
  const key = process.env.TIKTOK_CLIENT_KEY;
  const secret = process.env.TIKTOK_CLIENT_SECRET;
  return key && secret ? makeTikTokGateway(key, secret) : null;
}

/**
 * Check a poster's choices against TikTok's rules and the account as it is
 * now: the WorkspaceError code for the first thing wrong, or null.
 */
export function tiktokChoicesProblem(choices: TikTokChoices | null, creator: CreatorInfo | null): WorkspaceErrorCode | null {
  if (!choices || !choices.privacyLevel) return "social-tiktok-privacy-missing";
  if (creator && !creator.privacyLevels.includes(choices.privacyLevel)) return "social-tiktok-privacy-missing";
  if (choices.brandedContent && choices.privacyLevel === "SELF_ONLY") return "social-tiktok-branded-private";
  return null;
}
