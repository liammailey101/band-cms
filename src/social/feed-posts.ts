import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { socialFeedPosts } from "../db/schema";

/**
 * Reading an Artist's copied Instagram posts (src/social/feed.ts copies
 * them), apart from the copying so the Social feed Component loads nothing
 * of Social accounts or the network gateways.
 */

/** How many of the newest posts are kept. */
export const FEED_KEEP = 12;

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

