import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireOnArtist, type Actor } from "./permissions";
import { photoGalleries, videoGalleries } from "../db/schema";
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
  const option = (g: (typeof photos)[number]) => ({ id: g.id, title: g.publishedAt ? g.title : `${g.draft?.title ?? g.title} (not published)` });
  return { "photo-gallery": photos.map(option), "video-gallery": videos.map(option) };
}
