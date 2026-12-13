import type { Db } from "../db/client";
import { formatSize, isMediaKind, listMedia, loadArtistMedia, mediaThumbnail, needsAltText, type MediaItem } from "../media/media";
import { listTags } from "../media/media-tags";
import { MAX_BULK_ITEMS } from "./bulk-limits";
import type { MediaBrowsePage, MediaPickerOptions, MediaSummary } from "./media-summary";
import { requireOnArtist, type Actor } from "./permissions";
import { adminPath } from "./paths";
import { playedFile } from "../components/media";
import { isUuid } from "./uuid";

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
    preview: item.kind === "image" ? (large ? `${files}/w${large}.webp?v=${item.fileVersion}` : null) : item.kind === "file" ? null : `${files}/${playedFile(item)}?v=${item.fileVersion}`,
    href: `${libraryPath}/${item.id}`,
  };
}

/**
 * What a form's media fields need (src/admin/components/media-field.tsx): the items already chosen,
 * and where the media browser finds the rest.
 */
export async function mediaPickerOptions(db: Db, actor: Actor, workspaceSlug: string, artistId: string, chosenIds: string[]): Promise<MediaPickerOptions> {
  await requireOnArtist(db, actor, artistId, "use-media");
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const chosen = await loadArtistMedia(db, artistId, chosenIds);
  // In the order asked for, as several-item fields show them.
  const ordered = chosenIds.flatMap((id) => {
    const item = chosen.get(id);
    return item ? [mediaSummary(libraryPath, item)] : [];
  });
  return { chosen: [...new Map(ordered.map((item) => [item.id, item])).values()], browse: `${libraryPath}/browse`, upload: `${libraryPath}/upload-one` };
}

/** One page of the Artist's media for the media browser: one kind (or only captions files), searched and filtered by tag, newest first, with the Artist's tags to filter and tag uploads by. */
export async function browseMedia(
  db: Db,
  actor: Actor,
  workspaceSlug: string,
  artistId: string,
  query: { type?: string; q?: string; tag?: string; format?: string; page?: string; ids?: string },
): Promise<MediaBrowsePage> {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  // Items just uploaded (up to a bulk action's worth), all on one page.
  const ids = query.ids === undefined ? undefined : query.ids.split(",").filter(isUuid).slice(0, MAX_BULK_ITEMS);
  const [found, tags] = await Promise.all([
    listMedia(db, actor, artistId, {
      filter: {
        ...(isMediaKind(query.type) ? { type: query.type } : {}),
        ...(query.q ? { q: query.q.slice(0, 200) } : {}),
        ...(query.tag ? { tag: query.tag.slice(0, 50) } : {}),
        ...(query.format === "captions" ? { format: "captions" } : {}),
      },
      page: ids ? { page: 1, size: MAX_BULK_ITEMS } : { page, size: BROWSE_PAGE_SIZE },
      ...(ids ? { ids } : {}),
    }),
    listTags(db, actor, artistId),
  ]);
  return {
    items: found.items.map((item) => mediaSummary(libraryPath, item)),
    page: found.page,
    pageCount: found.pageCount,
    total: found.total,
    first: found.first,
    last: found.last,
    tags: tags.map((tag) => ({ name: tag.name, count: tag.count })),
  };
}

