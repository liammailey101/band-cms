import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { artists, componentInstances, pages, sites, workspaces } from "./schema";

/**
 * Demo data for local development: the pilot Workspace with one Artist and a
 * Site whose home Page holds a Rich text Component. Safe to run repeatedly.
 */
export async function seed(db: Db) {
  const [existing] = await db.select().from(sites).where(eq(sites.subdomain, "undertones"));
  if (existing) return;

  await db.transaction(async (tx) => {
    const [workspace] = await tx
      .insert(workspaces)
      .values({ name: "Midnight Mango" })
      .returning();
    const [artist] = await tx
      .insert(artists)
      .values({ workspaceId: workspace.id, name: "The Undertones" })
      .returning();
    const [site] = await tx
      .insert(sites)
      .values({ artistId: artist.id, name: "The Undertones", subdomain: "undertones" })
      .returning();
    const [home] = await tx
      .insert(pages)
      .values({ siteId: site.id, path: "/", title: "The Undertones", publishedAt: new Date() })
      .returning();
    await tx.insert(componentInstances).values({
      pageId: home.id,
      position: 0,
      type: "rich-text",
      props: {
        blocks: [
          { type: "heading", level: 1, text: "The Undertones" },
          { type: "paragraph", text: "Welcome to the official website of The Undertones." },
          { type: "paragraph", text: "Served by Band CMS." },
        ],
      },
    });
  });
}
