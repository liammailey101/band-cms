import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { gigName } from "../content/gig-names";
import { deleteGig, editableGig, publishGig, unpublishGig } from "../content/gigs";
import { deleteNewsPost, editableNewsPost, publishNewsPost, unpublishNewsPost } from "../content/news";
import { deletePhotoGallery, editablePhotoGallery, publishPhotoGallery, unpublishPhotoGallery } from "../content/photo-galleries";
import { deleteRelease, editableRelease, publishRelease, unpublishRelease } from "../content/releases";
import { deleteSong, editableSong, publishSong, unpublishSong } from "../content/songs";
import { deleteVideoGallery, editableVideoGallery, publishVideoGallery, unpublishVideoGallery } from "../content/video-galleries";
import { artistForMedia, deleteUnusedMedia, findMedia, retagMedia } from "../media/media";
import type { TagInput } from "../media/media-tags";
import type { MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { MAX_BULK_ITEMS } from "./bulk-limits";
import { requireOnArtist, type Actor, type ArtistAction } from "./permissions";
import { WorkspaceError, type WorkspaceErrorCode } from "./workspace-error";

/** What a bulk action did: how many items, and each refused item with why. */
export type BulkResult = { done: number; refused: { name: string; code: WorkspaceErrorCode }[] };

export const CONTENT_BULK_ACTIONS = ["publish", "unpublish", "delete"] as const;
export type ContentBulkAction = (typeof CONTENT_BULK_ACTIONS)[number];

type ItemAction = (db: Db, actor: Actor, artistId: string, itemId: string) => Promise<unknown>;
type ContentOps = Record<ContentBulkAction, ItemAction> & { nameOf: (db: Db, actor: Actor, artistId: string, itemId: string) => Promise<string> };

/** Each Content type's single-item actions, which a bulk action runs one item at a time. */
const CONTENT_OPS: Record<ContentType, ContentOps> = {
  news: {
    // Called with exactly these four: publishNewsPost's further, optional arguments are not a bulk action's.
    publish: (db, actor, artistId, id) => publishNewsPost(db, actor, artistId, id),
    unpublish: unpublishNewsPost,
    delete: deleteNewsPost,
    nameOf: async (db, actor, artistId, id) => (await editableNewsPost(db, actor, artistId, id)).draft.title,
  },
  gig: { publish: publishGig, unpublish: unpublishGig, delete: deleteGig, nameOf: async (...args) => gigName((await editableGig(...args)).draft) },
  release: { publish: publishRelease, unpublish: unpublishRelease, delete: deleteRelease, nameOf: async (...args) => (await editableRelease(...args)).draft.title },
  "photo-gallery": {
    publish: publishPhotoGallery,
    unpublish: unpublishPhotoGallery,
    delete: deletePhotoGallery,
    nameOf: async (...args) => (await editablePhotoGallery(...args)).draft.title,
  },
  "video-gallery": {
    publish: publishVideoGallery,
    unpublish: unpublishVideoGallery,
    delete: deleteVideoGallery,
    nameOf: async (...args) => (await editableVideoGallery(...args)).draft.title,
  },
  song: { publish: publishSong, unpublish: unpublishSong, delete: deleteSong, nameOf: async (...args) => (await editableSong(...args)).draft.title },
};

/** The role each bulk action needs at all; each item is then checked as its single action checks it. */
const NEEDS: Record<ContentBulkAction, ArtistAction> = { publish: "publish-content", unpublish: "publish-content", delete: "edit-content" };

/** Shown for an item that was deleted, or was never this list's, by the time the action reached it. */
const GONE = "An item no longer here";

/** Check a bulk choice: at least one item, and no more than a page. */
export function requireBulkChoice(itemIds: readonly string[]) {
  if (itemIds.length === 0) throw new WorkspaceError("bulk-nothing-chosen");
  if (itemIds.length > MAX_BULK_ITEMS) throw new WorkspaceError("bulk-too-many");
}

/**
 * Run `each` on every item, one at a time as if done singly: a refusal (a WorkspaceError) is
 * recorded against the item's name and the rest carry on; anything else stops the action.
 */
export async function runBulk(itemIds: readonly string[], nameOf: (id: string) => Promise<string>, each: (id: string) => Promise<unknown>): Promise<BulkResult> {
  const result: BulkResult = { done: 0, refused: [] };
  for (const id of new Set(itemIds)) {
    const name = await nameOf(id).catch((error) => {
      if (error instanceof WorkspaceError) return GONE;
      throw error;
    });
    try {
      await each(id);
      result.done += 1;
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      result.refused.push({ name, code: error.code });
    }
  }
  return result;
}

/** Publish, unpublish or delete chosen Content items of one type, each checked as its single action would be. */
export async function bulkContentAction(db: Db, actor: Actor, artistId: string, type: ContentType, action: ContentBulkAction, itemIds: readonly string[]) {
  requireBulkChoice(itemIds);
  await requireOnArtist(db, actor, artistId, NEEDS[action]);
  const ops = CONTENT_OPS[type];
  const result = await runBulk(
    itemIds,
    (id) => ops.nameOf(db, actor, artistId, id),
    (id) => ops[action](db, actor, artistId, id),
  );
  log.info("content.bulk_finished", { artistId, contentType: type, action, done: result.done, refused: result.refused.length });
  return result;
}

/** What can be done to ticked media. */
export const MEDIA_BULK_ACTIONS = ["add-tags", "remove-tags", "delete-unused"] as const;
/** The media bulk actions that change tags. */
export type MediaTagAction = Exclude<(typeof MEDIA_BULK_ACTIONS)[number], "delete-unused">;

/** Delete the chosen media items that nothing uses; each one still in use is refused by name. */
export async function bulkDeleteUnusedMedia(db: Db, actor: Actor, artistId: string, itemIds: readonly string[], options: { storage?: MediaStorage } = {}) {
  requireBulkChoice(itemIds);
  await artistForMedia(db, actor, artistId);
  const result = await runBulk(
    itemIds,
    async (id) => (await findMedia(db, actor, artistId, id)).title,
    (id) => deleteUnusedMedia(db, actor, artistId, id, options),
  );
  log.info("media.bulk_deleted", { artistId, done: result.done, refused: result.refused.length });
  return result;
}

/** Add the typed tags to every chosen media item, or take them off; a photo or video left with none is refused by name. */
export async function bulkTagMedia(db: Db, actor: Actor, artistId: string, action: MediaTagAction, itemIds: readonly string[], tags: TagInput) {
  requireBulkChoice(itemIds);
  if (tags.names.length === 0) throw new WorkspaceError("bulk-tags-missing", "tags");
  await artistForMedia(db, actor, artistId);
  const change = action === "add-tags" ? { add: tags.names, createSimilar: tags.createSimilar } : { remove: tags.names };
  const result = await runBulk(
    itemIds,
    async (id) => (await findMedia(db, actor, artistId, id)).title,
    (id) => retagMedia(db, actor, artistId, id, change),
  );
  log.info("media.bulk_tagged", { artistId, action, done: result.done, refused: result.refused.length });
  return result;
}
