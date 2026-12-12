import type { Db } from "../db/client";
import { loadArtistMedia, listMedia, mediaThumbnail, PICKER_PAGE, needsAltText } from "../media/media";
import type { Actor } from "./permissions";
import { adminPath } from "./paths";

/**
 * What a media setting's picker offers (src/admin/components/settings-fields.tsx):
 * the Artist's library, newest first, plus anything already chosen, in case it
 * is older than the list goes back.
 */
export async function mediaPickerOptions(db: Db, actor: Actor, workspaceSlug: string, artistId: string, chosenIds: string[]) {
  const { items: newest } = await listMedia(db, actor, artistId, { page: PICKER_PAGE });
  const chosen = await loadArtistMedia(db, artistId, chosenIds);
  const library = [...newest, ...[...chosen.values()].filter((item) => !newest.some((m) => m.id === item.id))];
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  return {
    options: library.map((item) => ({ id: item.id, title: item.title, kind: item.kind, needsAltText: needsAltText(item) })),
    thumbnail: (id: string) => {
      const item = library.find((m) => m.id === id);
      return item ? mediaThumbnail(libraryPath, item) : null;
    },
  };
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
