import type { Db } from "../db/client";
import { mediaKind, type MediaKind } from "../db/schema";
import { formatSize, listMedia, loadArtistMedia, mediaThumbnail, needsAltText, PICKER_PAGE, type MediaItem } from "../media/media";
import { listTags } from "../media/media-tags";
import type { MediaBrowsePage, MediaSummary } from "./media-summary";
import type { Actor } from "./permissions";
import { adminPath } from "./paths";

/** How many items the media browser shows at a time. */
export const BROWSE_PAGE_SIZE = 24;

/** What the media browser and media fields show of an item; `libraryPath` is the admin media library's path. */
export function mediaSummary(libraryPath: string, item: MediaItem): MediaSummary {
  const files = `${libraryPath}/${item.id}/file`;
  const large = item.variants.filter((width) => width <= 1024).pop() ?? item.variants[0];
  return {
    id: item.id,
    title: item.title,
    kind: item.kind,
    filename: item.filename,
    size: formatSize(item.size),
    width: item.width,
    height: item.height,
    altText: item.altText,
    caption: item.caption,
    credit: item.credit,
    needsAltText: needsAltText(item),
    thumbnail: mediaThumbnail(libraryPath, item),
    preview: item.kind === "image" ? (large ? `${files}/w${large}.webp?v=${item.fileVersion}` : null) : item.kind === "file" ? null : `${files}/original?v=${item.fileVersion}`,
    href: `${libraryPath}/${item.id}`,
  };
}

/**
 * What a form's media fields need (src/admin/components/media-field.tsx): the items already chosen,
 * and where the media browser finds the rest.
 */
export async function mediaPickerOptions(db: Db, actor: Actor, workspaceSlug: string, artistId: string, chosenIds: string[]) {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const chosen = await loadArtistMedia(db, artistId, chosenIds);
  return { chosen: [...chosen.values()].map((item) => mediaSummary(libraryPath, item)), browse: `${libraryPath}/browse` };
}

export type MediaPickerOptions = Awaited<ReturnType<typeof mediaPickerOptions>>;

const isMediaKind = (value: string | undefined): value is MediaKind => (mediaKind.enumValues as readonly (string | undefined)[]).includes(value);

/** One page of the Artist's media for the media browser: one kind, searched and filtered by tag, newest first, with the Artist's tags to filter by. */
export async function browseMedia(
  db: Db,
  actor: Actor,
  workspaceSlug: string,
  artistId: string,
  query: { type?: string; q?: string; tag?: string; page?: string },
): Promise<MediaBrowsePage> {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const [found, tags] = await Promise.all([
    listMedia(db, actor, artistId, {
      filter: {
        ...(isMediaKind(query.type) ? { type: query.type } : {}),
        ...(query.q ? { q: query.q.slice(0, 200) } : {}),
        ...(query.tag ? { tag: query.tag.slice(0, 50) } : {}),
      },
      page: { page, size: BROWSE_PAGE_SIZE },
    }),
    listTags(db, actor, artistId),
  ]);
  return { items: found.items.map((item) => mediaSummary(libraryPath, item)), page: found.page, pageCount: found.pageCount, total: found.total, tags: tags.map((tag) => tag.name) };
}

/**
 * What an image checklist (src/admin/components/image-checklist.tsx) offers:
 * the library's images, newest first, with thumbnails, plus any already
 * chosen that are older than the list goes back, so saving never drops them.
 */
export async function imageChecklistOptions(db: Db, actor: Actor, workspaceSlug: string, artistId: string, chosenIds: string[]) {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const { items: newest } = await listMedia(db, actor, artistId, { filter: { type: "image" }, page: PICKER_PAGE });
  const chosen = [...(await loadArtistMedia(db, artistId, chosenIds)).values()].filter((item) => item.kind === "image" && !newest.some((m) => m.id === item.id));
  return [...newest, ...chosen].map((item) => ({ id: item.id, title: item.title, thumbnail: mediaThumbnail(libraryPath, item), needsAltText: needsAltText(item) }));
}
