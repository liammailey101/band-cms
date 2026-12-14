import { eq } from "drizzle-orm";
import { grantFreeCreators } from "../src/ai/creator-purchase";
import { createDb } from "../src/db/client";
import { workspaces } from "../src/db/schema";

/**
 * Give a Workspace free builds of Design with AI (the creator, #219), to use
 * on Sites of its choosing: for us, never Workspaces. Such as the pilot's two:
 *   npm run billing:free-creators -- midnight-mango 2
 */
const [slug, count] = process.argv.slice(2);
if (!slug || !count || !/^\d+$/.test(count)) throw new Error("Usage: npm run billing:free-creators -- <workspace slug> <how many>");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, slug));
if (!workspace) throw new Error(`No Workspace ${slug}`);
const left = await grantFreeCreators(db, workspace.id, Number(count));
await db.$client.end();
console.log("%s has %d free %s of Design with AI", slug, left, left === 1 ? "build" : "builds");
