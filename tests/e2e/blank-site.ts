import { eq } from "drizzle-orm";
import { createSite } from "@/admin/artists";
import { getDb } from "@/db/client";
import { workspaces } from "@/db/schema";

/**
 * Add a blank Site (just an empty home Page) to the Artist at `artistPath`
 * (`/<workspace>/artists/<id>`), for checks that build their own Pages and
 * Detail layouts. Adding a Site from the Artist screen builds it from the
 * default Wireframes instead, which already has them.
 */
export async function addBlankSite(artistPath: string, site: { name: string; subdomain: string }): Promise<string> {
  const [, slug, , artistId] = artistPath.split("/");
  const db = getDb();
  const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, slug));
  const { id } = await createSite(db, workspace.id, artistId, site);
  return `/${slug}/sites/${id}`;
}
