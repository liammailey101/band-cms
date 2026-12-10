import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { artists, componentInstances, pages, sites, staff, workspaces } from "./schema";

/** The pilot Workspace's owner in local development; sign-in links go to the terminal. */
export const SEED_OWNER_EMAIL = "owner@midnightmango.test";
export const SEED_WORKSPACE_SLUG = "midnight-mango";

/**
 * Demo data for local development: the pilot Workspace with its owner, one
 * Artist and a Site whose home Page holds a Rich text Component. Safe to run
 * repeatedly, and fills in whatever an older seed left out.
 */
export async function seed(db: Db) {
  await db.transaction(async (tx) => {
    let [workspace] = await tx
      .select()
      .from(workspaces)
      .where(eq(workspaces.slug, SEED_WORKSPACE_SLUG));
    if (!workspace) {
      [workspace] = await tx
        .insert(workspaces)
        .values({ name: "Midnight Mango", slug: SEED_WORKSPACE_SLUG })
        .returning();
    }

    await tx
      .insert(staff)
      .values({
        workspaceId: workspace.id,
        email: SEED_OWNER_EMAIL,
        name: "Workspace Owner",
        isOwner: true,
      })
      .onConflictDoUpdate({
        target: [staff.workspaceId, staff.email],
        set: { isOwner: true },
      });

    const [existingSite] = await tx.select().from(sites).where(eq(sites.subdomain, "undertones"));
    if (existingSite) return;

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
