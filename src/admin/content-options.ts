import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireOnArtist, type Actor } from "./permissions";
import { newsPosts, photoGalleries, videoGalleries } from "../db/schema";
import type { ContentOptions } from "./components/settings-fields";

/**
 * What content settings offer in the Page builder (src/admin/components/settings-fields.tsx):
 * the Artist's items of each Content type a Component can pick, newest first.
 * Items not yet published are offered too, marked, since they show once published.
 */
export async function contentPickerOptions(db: Db, actor: Actor, artistId: string): Promise<ContentOptions> {
  await requireOnArtist(db, actor, artistId, "edit-design");
  const [photos, videos] = await Promise.all(
    [photoGalleries, videoGalleries].map((table) =>
      db
        .select({ id: table.id, title: table.title, draft: table.draft, publishedAt: table.publishedAt })
        .from(table)
        .where(eq(table.artistId, artistId))
        .orderBy(desc(table.date))
        .limit(500),
    ),
  );
  const posts = await db
    .select({ id: newsPosts.id, title: newsPosts.title, draft: newsPosts.draft, publishedAt: newsPosts.publishedAt })
    .from(newsPosts)
    .where(eq(newsPosts.artistId, artistId))
    .orderBy(sql`${newsPosts.publishedAt} desc nulls first`)
    .limit(200);
  const option = (g: { id: string; title: string; draft: { title: string } | null; publishedAt: Date | null }) => ({
    id: g.id,
    title: g.publishedAt ? g.title : `${g.draft?.title ?? g.title} (not published)`,
  });
  return { news: posts.map(option), "photo-gallery": photos.map(option), "video-gallery": videos.map(option) };
}
