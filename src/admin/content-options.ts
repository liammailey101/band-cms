import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireOnArtist, type Actor } from "./permissions";
import { photoGalleries } from "../db/schema";
import type { ContentOptions } from "./components/settings-fields";

/**
 * What content settings offer in the Page builder (src/admin/components/settings-fields.tsx):
 * the Artist's items of each Content type a Component can pick, newest first.
 * Items not yet published are offered too, marked, since they show once published.
 */
export async function contentPickerOptions(db: Db, actor: Actor, artistId: string): Promise<ContentOptions> {
  await requireOnArtist(db, actor, artistId, "edit-design");
  const galleries = await db
    .select({ id: photoGalleries.id, title: photoGalleries.title, draft: photoGalleries.draft, publishedAt: photoGalleries.publishedAt })
    .from(photoGalleries)
    .where(eq(photoGalleries.artistId, artistId))
    .orderBy(desc(photoGalleries.date))
    .limit(500);
  return {
    "photo-gallery": galleries.map((g) => ({ id: g.id, title: g.publishedAt ? g.title : `${g.draft?.title ?? g.title} (not published)` })),
  };
}
