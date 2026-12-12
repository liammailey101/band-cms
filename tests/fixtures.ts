import { and, eq, sql } from "drizzle-orm";
import { normaliseEmail } from "../src/admin/sign-in";
import type { Db } from "../src/db/client";
import {
  artists,
  componentInstances,
  media,
  mediaItemTags,
  mediaTags,
  newsPosts,
  pages,
  photoGalleries,
  releases,
  videoGalleries,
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

/**
 * A described, tagged photo in the Artist's media library (no file stored): what Content needs to be
 * published (#121). Pass `{ altText: null }` or `{ tagged: false }` for one that isn't ready.
 */
/** `kind: "video"` gives a tagged video instead. */
export async function givenPhoto(db: Db, artistId: string, input: { altText?: string | null; tagged?: boolean; kind?: "image" | "video" } = {}) {
  const kind = input.kind ?? "image";
  const [item] = await db
    .insert(media)
    .values({
      artistId,
      kind,
      title: "Band photo",
      filename: kind === "image" ? "band.png" : "band.mp4",
      contentType: kind === "image" ? "image/png" : "video/mp4",
      size: 1,
      altText: kind === "image" ? (input.altText === undefined ? "The band on stage" : input.altText) : null,
      variants: kind === "image" ? [320] : [],
    })
    .returning();
  if (input.tagged ?? true) {
    const [tag] = await db
      .insert(mediaTags)
      .values({ artistId, name: "live" })
      .onConflictDoUpdate({ target: [mediaTags.artistId, mediaTags.name], set: { name: "live" } })
      .returning();
    await db.insert(mediaItemTags).values({ mediaId: item.id, tagId: tag.id });
  }
  return item;
}

/**
 * Fill in what an unpublished Content item's Draft needs to be published (#121), for tests about something
 * else: News text and a cover, a Release's artwork and a track, a gallery's photo or video, and a tag on
 * each of the Artist's photos and videos.
 */
export async function givenPublishable(db: Db, kind: "news" | "release" | "photo-gallery" | "video-gallery", artistId: string, itemId: string) {
  const photo = await givenPhoto(db, artistId);
  // Whatever the item already shows needs a tag too: give the Artist's untagged photos and videos the new photo's.
  await db.execute(sql`
    insert into media_item_tags (media_id, tag_id)
    select m.id, t.tag_id from media m, (select tag_id from media_item_tags where media_id = ${photo.id}) t
    where m.artist_id = ${artistId} and m.kind in ('image', 'video')
      and not exists (select 1 from media_item_tags x where x.media_id = m.id)`);
  switch (kind) {
    case "news":
      return db
        .update(newsPosts)
        .set({
          draft: sql`${newsPosts.draft}
            || case when coalesce(jsonb_array_length(${newsPosts.draft}->'body'), 0) = 0 then ${JSON.stringify({ body: [{ type: "paragraph", text: "Loud." }] })}::jsonb else '{}'::jsonb end
            || case when ${newsPosts.draft}->>'coverImage' is null then ${JSON.stringify({ coverImage: photo.id })}::jsonb else '{}'::jsonb end`,
        })
        .where(eq(newsPosts.id, itemId));
    case "release":
      return db
        .update(releases)
        .set({
          draft: sql`${releases.draft} || case when ${releases.draft}->>'artwork' is null then ${JSON.stringify({ artwork: photo.id })}::jsonb else '{}'::jsonb end || case when jsonb_array_length(${releases.draft}->'tracks') = 0 then ${JSON.stringify({ tracks: [{ title: "Teenage Kicks", length: null, lyrics: "" }] })}::jsonb else '{}'::jsonb end`,
        })
        .where(eq(releases.id, itemId));
    case "photo-gallery":
      return db
        .update(photoGalleries)
        .set({ draft: sql`${photoGalleries.draft} || ${JSON.stringify({ photos: [{ media: photo.id, caption: "", credit: "" }] })}::jsonb` })
        .where(and(eq(photoGalleries.id, itemId), sql`jsonb_array_length(${photoGalleries.draft}->'photos') = 0`));
    case "video-gallery":
      return db
        .update(videoGalleries)
        .set({ draft: sql`${videoGalleries.draft} || ${JSON.stringify({ videos: [{ source: "youtube", ref: "dQw4w9WgXcQ", title: "", description: "", captions: null }] })}::jsonb` })
        .where(and(eq(videoGalleries.id, itemId), sql`jsonb_array_length(${videoGalleries.draft}->'videos') = 0`));
  }
}
