import { createDb } from "../src/db/client";
import { instagramFeedGateway, refreshAllSocialFeeds } from "../src/social/feed";

/** The Social feed refresh, run by hand: copy each Artist's latest Instagram posts. */
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
const result = await refreshAllSocialFeeds(db, instagramFeedGateway());
await db.$client.end();
console.log("Social feeds: %d Artists, %d failed", result.artists, result.failed);
