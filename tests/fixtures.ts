import { normaliseEmail } from "../src/admin/sign-in";
import type { Db } from "../src/db/client";
import {
  artists,
  componentInstances,
  pages,
  sites,
  staff,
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
  const workspace = await givenWorkspace(db);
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

let workspaceCount = 0;

/** Insert a Workspace for a test; its slug defaults to a unique one. */
export async function givenWorkspace(db: Db, input: { name?: string; slug?: string } = {}) {
  workspaceCount += 1;
  const [workspace] = await db
    .insert(workspaces)
    .values({
      name: input.name ?? "Test Management",
      slug: input.slug ?? `test-workspace-${workspaceCount}`,
    })
    .returning();
  return workspace;
}

/** Insert a Staff account in a Workspace for a test. */
export async function givenStaff(
  db: Db,
  input: { workspaceId: string; email: string; name?: string; isOwner?: boolean },
) {
  const [person] = await db
    .insert(staff)
    .values({
      workspaceId: input.workspaceId,
      email: normaliseEmail(input.email),
      name: input.name ?? "Test Staff",
      isOwner: input.isOwner ?? false,
    })
    .returning();
  return person;
}

/** Insert an Artist in a Workspace for a test, with no Site. */
export async function givenArtist(db: Db, input: { workspaceId: string; name: string }) {
  const [artist] = await db.insert(artists).values(input).returning();
  return artist;
}
