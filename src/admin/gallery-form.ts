import { GALLERY_MESSAGES } from "@/admin/forms/messages";
import type { SettingsField } from "@/components/definition";
import type { PhotoGalleryDraftInput } from "@/content/photo-galleries";
import type { Db } from "@/db/client";
import type { GalleryPhoto, PhotoGalleryDraft } from "@/db/schema";
import { loadArtistMedia, mediaThumbnail, needsAltText } from "@/media/media";
import type { EditorPhoto } from "./components/photo-list-editor";
import { adminPath } from "./paths";
import { requireOnArtist, type Actor } from "./permissions";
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

/** What the gallery screen shows of each photo: its title, thumbnail and whether it still needs alt text. */
export async function galleryEditorData(db: Db, actor: Actor, workspaceSlug: string, artistId: string, photos: GalleryPhoto[]) {
  await requireOnArtist(db, actor, artistId, "use-media");
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const found = await loadArtistMedia(db, artistId, photos.map((p) => p.media));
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
  return { photos: editorPhotos, libraryPath };
}
