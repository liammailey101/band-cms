import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { and, desc, eq, isNull, notInArray } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import type { Db } from "../db/client";
import { socialAccounts, socialFeedPosts } from "../db/schema";
import { artistHasPlusSite } from "../billing/plus-check";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { describeError, log } from "../observability/log";
import { decryptSecret } from "../security/secrets";
import { markTokenRefused } from "./accounts";
import { graph, GRAPH_VERSION } from "./meta";
import { SocialNetworkError } from "./network-error";

/**
 * The Social feed (CONTEXT.md: Social feed): an Artist's recent Instagram
 * posts, copied every few hours so their Sites show them without loading
 * anything from Instagram. Images are stored as WebP beside the Artist's
 * media; only the newest FEED_KEEP posts are kept. Only for Artists with a
 * Site on Plus (the Component shows only there).
 */

export const FEED_KEEP = 12;
/** How wide the copied images are: enough for a three-column grid on a wide screen. */
const FEED_WIDTH = 640;
/** One slow answer from Instagram mustn't hold up the job for every other Artist. */
const FETCH_TIMEOUT_MS = 10_000;
/** Instagram's images are well under this; anything bigger isn't read. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export type InstagramPost = { id: string; caption: string; mediaType: string; imageUrl: string | null; permalink: string; postedAt: Date };

/** Reading an Instagram account's recent posts and fetching their images; a fake in tests. Refusals throw SocialNetworkError. */
export type InstagramFeedGateway = {
  recentPosts(input: { igUserId: string; token: string; limit: number }): Promise<InstagramPost[]>;
  fetchImage(url: string): Promise<Uint8Array>;
};

type MediaRow = { id: string; caption?: string; media_type: string; media_url?: string; thumbnail_url?: string; permalink: string; timestamp: string };

export function makeInstagramFeedGateway(fetcher: typeof fetch = fetch): InstagramFeedGateway {
  return {
    async recentPosts({ igUserId, token, limit }) {
      const params = new URLSearchParams({ fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp", limit: String(limit), access_token: token });
      const body = await graph<{ data: MediaRow[] }>(fetcher, `https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/media?${params}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      return body.data.map((row) => ({
        id: row.id,
        caption: row.caption ?? "",
        mediaType: row.media_type,
        // A video shows as its cover image.
        imageUrl: row.media_type === "VIDEO" ? (row.thumbnail_url ?? null) : (row.media_url ?? null),
        permalink: row.permalink,
        postedAt: new Date(row.timestamp),
      }));
    },
    async fetchImage(url) {
      let response: Response;
      try {
        response = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      } catch (error) {
        throw new SocialNetworkError("unavailable", error instanceof Error ? error.message : "network error");
      }
      if (!response.ok) throw new SocialNetworkError("unavailable", `Instagram image ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > MAX_IMAGE_BYTES) throw new SocialNetworkError("refused", `Instagram image of ${bytes.length} bytes is too big`);
      return bytes;
    },
  };
}

export const instagramFeedGateway = () => makeInstagramFeedGateway();

/** A post's address on Instagram, never anything a link could run or send elsewhere. */
export function isInstagramLink(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "www.instagram.com" || parsed.hostname === "instagram.com");
  } catch {
    return false;
  }
}

type Options = { now?: Date; storage?: MediaStorage };

/**
 * Bring one Artist's copy of its Instagram posts up to date: new posts are
 * copied (image resized to WebP), changed captions kept, posts no longer
 * among the newest dropped with their images. Returns how many were added.
 */
export async function refreshSocialFeed(db: Db, artistId: string, gateway: InstagramFeedGateway, options: Options = {}) {
  const storage = options.storage ?? mediaStorage();
  const now = options.now ?? new Date();
  const [account] = await db
    .select()
    .from(socialAccounts)
    .where(and(eq(socialAccounts.artistId, artistId), eq(socialAccounts.network, "instagram"), isNull(socialAccounts.needsReconnectSince)));
  if (!account || !(await artistHasPlusSite(db, artistId))) return { added: 0, removed: 0 };
  const token = decryptSecret(account.accessTokenEncrypted);
  if (token === null) throw new SocialNetworkError("auth", "The stored token can't be read");

  let posts: InstagramPost[];
  try {
    posts = (await gateway.recentPosts({ igUserId: account.externalId, token, limit: FEED_KEEP })).slice(0, FEED_KEEP);
  } catch (error) {
    if (error instanceof SocialNetworkError && error.reason === "auth") {
      await markTokenRefused(db, artistId, "instagram");
    }
    throw error;
  }
  const existing = await db.select().from(socialFeedPosts).where(eq(socialFeedPosts.artistId, artistId));
  let added = 0;
  for (const post of posts) {
    const known = existing.find((row) => row.externalId === post.id);
    if (known) {
      if (known.caption !== post.caption || known.permalink !== post.permalink) {
        await db.update(socialFeedPosts).set({ caption: post.caption, permalink: post.permalink, fetchedAt: now }).where(eq(socialFeedPosts.id, known.id));
      }
      continue;
    }
    // Only links to Instagram itself are shown: the Site uses them as links.
    if (!isInstagramLink(post.permalink)) continue;
    if (!post.imageUrl) {
      log.info("social.feed_post_skipped", { artistId, externalId: post.id, reason: "no-image" });
      continue;
    }
    try {
      const original = await gateway.fetchImage(post.imageUrl);
      const { data, info } = await sharp(original).rotate().resize({ width: FEED_WIDTH, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      // The image is stored first, so a row never points at an image that isn't there.
      const id = randomUUID();
      await storage.put(mediaKeys.feedImage(artistId, id), new Uint8Array(data));
      const inserted = await db
        .insert(socialFeedPosts)
        .values({ id, artistId, externalId: post.id, caption: post.caption, mediaType: post.mediaType, permalink: post.permalink, postedAt: post.postedAt, width: info.width, height: info.height, fetchedAt: now })
        .onConflictDoNothing()
        .returning({ id: socialFeedPosts.id });
      if (inserted.length === 0) {
        // Another run copied it first.
        await storage.deleteFolder(mediaKeys.folder(artistId, id));
        continue;
      }
      added += 1;
    } catch (error) {
      // One image that can't be read or fetched is skipped; the next run tries it again.
      log.warn("social.feed_image_failed", { artistId, externalId: post.id, error: describeError(error) });
    }
  }
  const keep = posts.map((p) => p.id);
  const gone = await db
    .delete(socialFeedPosts)
    .where(and(eq(socialFeedPosts.artistId, artistId), keep.length ? notInArray(socialFeedPosts.externalId, keep) : undefined))
    .returning({ id: socialFeedPosts.id });
  for (const row of gone) await storage.deleteFolder(mediaKeys.folder(artistId, row.id));
  log.info("social.feed_refreshed", { artistId, posts: posts.length, added, removed: gone.length });
  return { added, removed: gone.length };
}

/** The job: refresh every Artist with a connected Instagram account. One failing doesn't stop the others. */
export async function refreshAllSocialFeeds(db: Db, gateway: InstagramFeedGateway, options: Options = {}) {
  const artists = await db.selectDistinct({ artistId: socialAccounts.artistId }).from(socialAccounts).where(eq(socialAccounts.network, "instagram"));
  let failed = 0;
  for (const { artistId } of artists) {
    try {
      await refreshSocialFeed(db, artistId, gateway, options);
    } catch (error) {
      failed += 1;
      log.warn("social.feed_refresh_failed", { artistId, error: describeError(error) });
    }
  }
  log.info("social.feed_refresh_all", { artists: artists.length, failed });
  return { artists: artists.length, failed };
}

export type FeedPost = { id: string; caption: string; mediaType: string; permalink: string; postedAt: Date; width: number; height: number };

/** The Artist's copied posts, newest first, for the Social feed Component. */
export async function feedPostsOf(db: Pick<Db, "select">, artistId: string, limit: number): Promise<FeedPost[]> {
  return db
    .select({ id: socialFeedPosts.id, caption: socialFeedPosts.caption, mediaType: socialFeedPosts.mediaType, permalink: socialFeedPosts.permalink, postedAt: socialFeedPosts.postedAt, width: socialFeedPosts.width, height: socialFeedPosts.height })
    .from(socialFeedPosts)
    .where(eq(socialFeedPosts.artistId, artistId))
    .orderBy(desc(socialFeedPosts.postedAt))
    .limit(limit);
}

/** A copied post's image, if the post is this Artist's. */
export async function feedImageOf(db: Pick<Db, "select">, artistId: string, postId: string, storage: MediaStorage = mediaStorage()) {
  if (!isUuid(postId)) return null;
  const [row] = await db.select({ id: socialFeedPosts.id }).from(socialFeedPosts).where(and(eq(socialFeedPosts.id, postId), eq(socialFeedPosts.artistId, artistId)));
  return row ? storage.get(mediaKeys.feedImage(artistId, row.id)) : null;
}

