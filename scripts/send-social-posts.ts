import { devMailer } from "../src/email/dev-mailer";
import { createDb } from "../src/db/client";
import { sendDueSocialPosts } from "../src/social/posts";
import { socialPublisher } from "../src/social/publisher";

/** Scheduled Social posts, run by hand: send those whose time has come. ADMIN_ORIGIN gives links in failure emails. */
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
const adminOrigin = process.env.ADMIN_ORIGIN ?? `http://admin.${process.env.PLATFORM_DOMAIN ?? "bandcms.localhost"}:3000`;
const result = await sendDueSocialPosts(db, adminOrigin, { publisher: socialPublisher(), mailer: devMailer() });
await db.$client.end();
console.log("Social posts: %d due, %d sent, %d failed", result.posts, result.sent, result.failed);
