import type { Db } from "../src/db/client";
import {
  artists,
  componentInstances,
  pages,
  sites,
  workspaces,
} from "../src/db/schema";

type ComponentInput = { type: string; props: unknown };
type PageInput = {
  path: string;
  title: string;
  published?: boolean;
  components?: ComponentInput[];
};

/** Insert a Workspace → Artist → Site, with optional Pages, for a test. */
export async function givenSite(
  db: Db,
  input: { subdomain: string; name?: string; pages?: PageInput[] },
) {
  const [workspace] = await db
    .insert(workspaces)
    .values({ name: "Test Management" })
    .returning();
  const [artist] = await db
    .insert(artists)
    .values({ workspaceId: workspace.id, name: "Test Artist" })
    .returning();
  const [site] = await db
    .insert(sites)
    .values({
      artistId: artist.id,
      name: input.name ?? "Test Site",
      subdomain: input.subdomain,
    })
    .returning();

  for (const p of input.pages ?? []) {
    const [page] = await db
      .insert(pages)
      .values({
        siteId: site.id,
        path: p.path,
        title: p.title,
        publishedAt: p.published === false ? null : new Date(),
      })
      .returning();
    const components = p.components ?? [];
    if (components.length > 0) {
      await db.insert(componentInstances).values(
        components.map((c, position) => ({
          pageId: page.id,
          position,
          type: c.type,
          props: c.props,
        })),
      );
    }
  }
  return site;
}
