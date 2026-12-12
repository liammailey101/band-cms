import { GALLERY_MESSAGES } from "@/admin/forms/messages";
import type { SettingsField } from "@/components/definition";
import type { PhotoGalleryDraftInput } from "@/content/photo-galleries";
import type { Db } from "@/db/client";
import type { GalleryPhoto, PhotoGalleryDraft } from "@/db/schema";
import { listMedia, loadArtistMedia, PICKER_PAGE, mediaThumbnail, needsAltText } from "@/media/media";
import type { EditorPhoto } from "./components/photo-list-editor";
import { adminPath } from "./paths";
import type { Actor } from "./permissions";
import { field } from "./request-context";

/** The Photo gallery form's own fields; its photos have their own editor. */
export const GALLERY_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text", check: "title", count: "title" },
  { name: "date", label: "Date", kind: "date", check: "requiredDate", messages: GALLERY_MESSAGES, hint: "When the photos were taken, such as the gig's date." },
  { name: "description", label: "Description", kind: "textarea", hint: "Optional, up to 2,000 characters. The gallery's page can show it under the title." },
  { name: "cover", label: "Cover", kind: "media", accept: "image", hint: "Optional: lists show the first photo when none is chosen." },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
];

export const NEW_GALLERY_FIELDS = GALLERY_FIELDS.filter((f) => f.name === "title" || f.name === "date");

export function galleryFormValues(draft: PhotoGalleryDraft): Record<string, string> {
  return { title: draft.title, date: draft.date, description: draft.description ?? "", cover: draft.cover ?? "", slug: draft.slug };
}

/** The posted Photo gallery form: photos in order (less those ticked Remove), plus photos ticked to add from the library. */
export function galleryInput(form: FormData): PhotoGalleryDraftInput {
  const all = (name: string) => form.getAll(name).map((value) => (typeof value === "string" ? value : ""));
  const removed = new Set(all("photoRemove"));
  const [media, captions, credits] = [all("photoMedia"), all("photoCaption"), all("photoCredit")];
  return {
    title: field(form, "title"),
    slug: field(form, "slug"),
    date: field(form, "date"),
    description: field(form, "description"),
    cover: field(form, "cover"),
    photos: media.map((id, i) => ({ media: id, caption: captions[i] ?? "", credit: credits[i] ?? "" })).filter((p) => !removed.has(p.media)),
    add: all("addPhoto"),
  };
}

/**
 * What the gallery screen shows: each photo with its title, thumbnail and
 * whether it still needs alt text; and the library's other images to add,
 * newest first, optionally matching a search.
 */
export async function galleryEditorData(db: Db, actor: Actor, workspaceSlug: string, artistId: string, photos: GalleryPhoto[], search: string) {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const [found, library] = await Promise.all([
    loadArtistMedia(db, artistId, photos.map((p) => p.media)),
    listMedia(db, actor, artistId, { filter: { type: "image", q: search }, page: PICKER_PAGE }).then((found) => found.items),
  ]);
  const inGallery = new Set(photos.map((p) => p.media));
  const editorPhotos: EditorPhoto[] = photos.map((photo) => {
    const item = found.get(photo.media);
    return {
      ...photo,
      title: item?.title ?? "Deleted from the media library",
      thumbnail: item ? mediaThumbnail(libraryPath, item) : null,
      href: `${libraryPath}/${photo.media}`,
      needsAltText: item ? needsAltText(item) : false,
    };
  });
  const addable = library
    .filter((item) => !inGallery.has(item.id))
    .map((item) => ({ id: item.id, title: item.title, thumbnail: mediaThumbnail(libraryPath, item), needsAltText: needsAltText(item) }));
  return { photos: editorPhotos, addable, libraryPath };
}
