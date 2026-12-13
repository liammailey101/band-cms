import type { SocialNetwork, TikTokChoices } from "../db/schema";
import { GRAPH_VERSION } from "./meta";
import { SocialNetworkError } from "./network-error";
import { tiktokChoicesProblem, tiktokGateway, type TikTokGateway } from "./tiktok";

/**
 * Sending one Social post to one network, so the rest of the app and its
 * tests never call a network directly. `socialPublisher()` is the real one.
 * A refusal throws SocialNetworkError (reason "auth": the account must be connected again).
 */
export type PublishInput = {
  network: SocialNetwork;
  externalId: string;
  token: string;
  text: string;
  link: string | null;
  imageUrl: string | null;
  /** TikTok: the poster's choices, and the uploaded video to send instead of the image. */
  tiktok?: TikTokChoices | null;
  video?: { bytes: Uint8Array; contentType: string } | null;
};
export type SocialPublisher = { publish(input: PublishInput): Promise<{ url: string | null }> };

/** The most each network takes in a post's text. */
export const TEXT_LIMITS: Record<SocialNetwork, number> = { facebook: 63206, instagram: 2200, tiktok: 2200 };
/** Networks that can't post without an image or video. */
export const NEEDS_IMAGE: Record<SocialNetwork, boolean> = { facebook: false, instagram: true, tiktok: true };

const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

async function graphPost<T>(fetcher: typeof fetch, url: string, params: Record<string, string>, method = "POST"): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(method === "POST" ? url : `${url}?${new URLSearchParams(params)}`, method === "POST" ? { method, body: new URLSearchParams(params) } : undefined);
  } catch (error) {
    throw new SocialNetworkError("unavailable", error instanceof Error ? error.message : "network error");
  }
  const body = (await response.json().catch(() => ({}))) as { error?: { code?: number; message?: string } } & T;
  if (response.ok && !body.error) return body;
  const code = body.error?.code;
  const reason = code === 190 || code === 102 || response.status === 401 ? "auth" : response.status >= 500 ? "unavailable" : "refused";
  throw new SocialNetworkError(reason, body.error?.message ?? `HTTP ${response.status}`);
}

export function makeSocialPublisher(fetcher: typeof fetch = fetch, tiktok: TikTokGateway | null = tiktokGateway()): SocialPublisher {
  return {
    async publish({ network, externalId, token, text, link, imageUrl, tiktok: choices, video }) {
      if (network === "facebook") {
        const post = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/feed`, { message: text, ...(link ? { link } : {}), access_token: token });
        return { url: `https://www.facebook.com/${post.id}` };
      }
      if (network === "instagram") {
        if (!imageUrl) throw new SocialNetworkError("refused", "Instagram needs an image");
        const container = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/media`, { image_url: imageUrl, caption: text, access_token: token });
        const media = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/media_publish`, { creation_id: container.id, access_token: token });
        const found = await graphPost<{ permalink?: string }>(fetcher, `${GRAPH}/${media.id}`, { fields: "permalink", access_token: token }, "GET").catch(() => ({ permalink: undefined }));
        return { url: found.permalink ?? null };
      }
      if (network === "tiktok") {
        if (!tiktok) throw new SocialNetworkError("unavailable", "Posting to TikTok isn't switched on");
        await postToTikTok(tiktok, { token, text, imageUrl, choices: choices ?? null, video: video ?? null });
        return { url: null };
      }
      throw new SocialNetworkError("refused", `Posting to ${network} isn't available yet`);
    },
  };
}

/**
 * TikTok's rules for a direct post: read the account's creator info first
 * (it refuses when the account can't post now), keep to the privacy levels
 * it offers, and never allow an interaction the account has switched off.
 * TikTok then processes the post for a few minutes; there is no link yet.
 */
async function postToTikTok(gateway: TikTokGateway, input: { token: string; text: string; imageUrl: string | null; choices: TikTokChoices | null; video: { bytes: Uint8Array; contentType: string } | null }) {
  const creator = await gateway.creatorInfo(input.token);
  const problem = tiktokChoicesProblem(input.choices, creator);
  if (problem || !input.choices) throw new SocialNetworkError("refused", "TikTok no longer offers the privacy choice made for this post. Post it again and choose who can see it.");
  const choices: TikTokChoices = {
    ...input.choices,
    allowComment: input.choices.allowComment && !creator.commentDisabled,
    allowDuet: input.choices.allowDuet && !creator.duetDisabled,
    allowStitch: input.choices.allowStitch && !creator.stitchDisabled,
  };
  if (input.video) return gateway.postVideo({ token: input.token, text: input.text, choices, video: input.video.bytes, contentType: input.video.contentType });
  if (!input.imageUrl) throw new SocialNetworkError("refused", "TikTok needs a photo or a video, and this item has neither.");
  return gateway.postPhoto({ token: input.token, text: input.text, choices, imageUrl: input.imageUrl });
}

export const socialPublisher = () => makeSocialPublisher();
