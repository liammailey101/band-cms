import { requirePublishable, PHOTO_GALLERY_RULES, needsAttention } from "./publish-rules";
import { and, eq, sql } from "drizzle-orm";
import type { ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere, yearWhere } from "./content-list";
import { searchWhere } from "../db/like";
import { GALLERY_MESSAGES } from "@/admin/forms/messages";
import { checkFieldsAsync, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import { photoGalleries, type GalleryPhoto, type PhotoGalleryDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia } from "../media/media";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { artistImage } from "./artist-image";
import { descriptionFromInput } from "./fields";
import { withSlug } from "./slugs";

/**
 * Photo galleries (CONTEXT.md: Photo gallery): photos from an Artist's media
 * library, in an order Editors choose, with captions and credits. Shown on
 * every Site of the Artist (ADR 0001) once published; changes go to a Draft
 * first (src/content/draft-engine.ts).
 */

export type PhotoGalleryRow = typeof photoGalleries.$inferSelect;

export type GalleryPhotoInput = { media: string; caption: string; credit: string };

export type PhotoGalleryDraftInput = {
  title: string;
  slug: string;
  date: string;
  description: string;
  cover: string;
  /** The gallery's photos in the order posted. */
  photos: GalleryPhotoInput[];
  /** Media ids to add at the end, as chosen from the library. */
  add: string[];
};

export const MAX_PHOTOS = 500;

const engine = draftEngine<PhotoGalleryRow, PhotoGalleryDraft>({
  contentType: "photo-gallery",
  table: photoGalleries,
  kind: "gallery",
  notFound: "gallery-not-found",
  slugIndex: "photo_galleries_artist_slug_unique",
  liveDraft,
  // WCAG 1.1.1: every photo goes live only once described (or marked decorative) in the media library.
  beforePublish: (tx, artistId, draft) => requirePublishable(tx, artistId, PHOTO_GALLERY_RULES, draft),
});

/** The Artist's Photo galleries for the admin list, newest date first, with how many photos each has. */
export async function listPhotoGalleries(db: Db, actor: Actor, artistId: string, options: { page?: PageRequest; filter?: ListFilter } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { page, filter = {} } = options;
  const shownDate = sql`coalesce((${photoGalleries.draft}->>'date')::date, ${photoGalleries.date})`;
  // Counted in the database, so the list never reads every gallery's photos.
  const shownTitle = sql`coalesce(${photoGalleries.draft}->>'title', ${photoGalleries.title})`;
  if (filter.status === "attention") await attention.refresh(db, artistId);
  const where = and(
    eq(photoGalleries.artistId, artistId),
    searchWhere(filter.q, shownTitle),
    contentStatusWhere(photoGalleries, "photo-gallery", filter.status),
    yearWhere(filter.year, shownDate),
  );
  const order = contentOrder(filter.sort, { date: shownDate, title: shownTitle, id: photoGalleries.id });
  return fetchPage(page, () => countRows(db, photoGalleries, where), async (limit, offset) => {
    const rows = await limited(
      db
        .select({
          id: photoGalleries.id,
          title: sql<string>`coalesce(${photoGalleries.draft}->>'title', ${photoGalleries.title})`,
          date: sql<string>`${shownDate}::text`,
          photoCount: sql<number>`jsonb_array_length(coalesce(${photoGalleries.draft}->'photos', ${photoGalleries.photos}))::int`,
          publishedAt: photoGalleries.publishedAt,
          hasDraft: sql<boolean>`${photoGalleries.draft} is not null`,
        })
        .from(photoGalleries)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    );
    return rows.map(({ publishedAt, hasDraft, ...row }) => ({ ...row, editStatus: editStatusOf({ publishedAt, draft: hasDraft || null }) }));
  });
}

export const galleryEditStatus: (row: Pick<PhotoGalleryRow, "publishedAt" | "draft">) => EditStatus = editStatusOf;

/** Start a Photo gallery from its title and date: a Draft with no photos yet. */
export async function createPhotoGallery(db: Db, actor: Actor, artistId: string, input: { title: string; date: string }) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await galleryFieldsFromInput(db, artistId, { ...input, slug: "", description: "", cover: "", photos: [], add: [] });
  return engine.create(db, actor, artistId, fields, { slugTyped: false });
}

/** Add a whole Photo gallery at once, as a Draft: how a spreadsheet import adds them. */
export async function createPhotoGalleryFrom(db: Db, actor: Actor, artistId: string, input: PhotoGalleryDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await galleryFieldsFromInput(db, artistId, input);
  return engine.create(db, actor, artistId, fields, { slugTyped: input.slug.trim() !== "" });
}

/** A Photo gallery as its editor sees it: the Draft if there is one, else the live gallery. */
export const editablePhotoGallery = engine.editable;

/** Save the form to the gallery's Draft. */
export async function savePhotoGalleryDraft(db: Db, actor: Actor, artistId: string, galleryId: string, input: PhotoGalleryDraftInput) {
  // Checked before reading the form, which looks up the Artist's media; the engine checks again.
  await requireOnArtist(db, actor, artistId, "edit-content");
  await engine.save(db, actor, artistId, galleryId, await galleryFieldsFromInput(db, artistId, input));
}

/** Make the gallery's Draft live on every Site of the Artist. Refused while any photo has no alt text. */
export const publishPhotoGallery = engine.publish;
/** Take a gallery off every Site, keeping it as a Draft. */
export const unpublishPhotoGallery = engine.unpublish;
/** Throw away a live gallery's unpublished changes. */
export const discardPhotoGalleryDraft = engine.discard;
/** Delete a gallery for good, from every Site. Its photos stay in the media library. */
export const deletePhotoGallery = engine.remove;

/** The Artist whose galleries these are, for those who may manage them. */
export const galleriesArtist = contentArtist;

/** The form's values, checked. Photos must be the Artist's own images; a photo added twice is kept once. */
export async function galleryFieldsFromInput(db: Pick<Db, "select">, artistId: string, input: PhotoGalleryDraftInput): Promise<PhotoGalleryDraft> {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = await checkFieldsAsync({
    title: () => need(CHECKS.title(input.title), "title"),
    date: () => need(CHECKS.requiredDate(input.date), "date", GALLERY_MESSAGES),
    description: () => descriptionFromInput(input.description),
    photos: () => galleryPhotosFromInput(db, artistId, input),
    cover: () => artistImage(db, artistId, input.cover, "cover"),
    slug: () => need(CHECKS.slug(input.slug), "slug"),
  });
  return withSlug(fields);
}

/** The gallery's photos in order, then those ticked to add; a photo added twice is kept once. */
async function galleryPhotosFromInput(db: Pick<Db, "select">, artistId: string, input: PhotoGalleryDraftInput) {
  const rows: GalleryPhoto[] = [];
  const seen = new Set<string>();
  for (const photo of [...input.photos, ...input.add.map((media) => ({ media, caption: "", credit: "" }))]) {
    const media = photo.media.trim().toLowerCase();
    if (!media || seen.has(media)) continue;
    seen.add(media);
    const caption = photo.caption.trim();
    const credit = photo.credit.trim();
    if (caption.length > 300 || credit.length > 200) throw new WorkspaceError("gallery-photo-invalid", "photos");
    rows.push({ media, caption, credit });
  }
  if (rows.length > MAX_PHOTOS) throw new WorkspaceError("gallery-too-many-photos", "photos");
  const found = await loadArtistMedia(db, artistId, rows.map((r) => r.media));
  // Only the Artist's own images: anything else would never show on its Sites.
  if (!rows.every((r) => isUuid(r.media) && found.get(r.media)?.kind === "image")) throw new WorkspaceError("media-not-found", "photos");
  return rows;
}

function liveDraft(row: PhotoGalleryRow): PhotoGalleryDraft {
  return { slug: row.slug, title: row.title, date: row.date, description: row.description, cover: row.cover, photos: row.photos };
}

/** Live photo galleries that break the publish rules: shown as Needs attention (#121). */
const attention = needsAttention("photo-gallery", photoGalleries, PHOTO_GALLERY_RULES, liveDraft);

/** Finds live items that need attention (#121): `among` (what each lacks, by id) and `refresh` (before the status filter). */
export const photoGalleriesNeedingAttention = attention;
