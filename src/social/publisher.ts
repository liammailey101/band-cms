import type { SocialNetwork } from "../db/schema";
import { GRAPH_VERSION, MetaError } from "./meta";

/**
 * Sending one Social post to one network, so the rest of the app and its
 * tests never call a network directly. `socialPublisher()` is the real one.
 * A refusal throws MetaError (reason "auth": the account must be connected again).
 */
export type PublishInput = { network: SocialNetwork; externalId: string; token: string; text: string; link: string | null; imageUrl: string | null };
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
    throw new MetaError("unavailable", error instanceof Error ? error.message : "network error");
  }
  const body = (await response.json().catch(() => ({}))) as { error?: { code?: number; message?: string } } & T;
  if (response.ok && !body.error) return body;
  const code = body.error?.code;
  const reason = code === 190 || code === 102 || response.status === 401 ? "auth" : response.status >= 500 ? "unavailable" : "refused";
  throw new MetaError(reason, body.error?.message ?? `HTTP ${response.status}`);
}

export function makeSocialPublisher(fetcher: typeof fetch = fetch): SocialPublisher {
  return {
    async publish({ network, externalId, token, text, link, imageUrl }) {
      if (network === "facebook") {
        const post = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/feed`, { message: text, ...(link ? { link } : {}), access_token: token });
        return { url: `https://www.facebook.com/${post.id}` };
      }
      if (network === "instagram") {
        if (!imageUrl) throw new MetaError("refused", "Instagram needs an image");
        const container = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/media`, { image_url: imageUrl, caption: text, access_token: token });
        const media = await graphPost<{ id: string }>(fetcher, `${GRAPH}/${externalId}/media_publish`, { creation_id: container.id, access_token: token });
        const found = await graphPost<{ permalink?: string }>(fetcher, `${GRAPH}/${media.id}`, { fields: "permalink", access_token: token }, "GET").catch(() => ({ permalink: undefined }));
        return { url: found.permalink ?? null };
      }
      throw new MetaError("refused", `Posting to ${network} isn't available yet`);
    },
  };
}

export const socialPublisher = () => makeSocialPublisher();
