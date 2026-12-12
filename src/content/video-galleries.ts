import { and, eq, sql } from "drizzle-orm";
import { LIST_FILTERS } from "../admin/lists/list-specs";
import { sortOf, type ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere, searchWhere, yearWhere } from "./content-list";
import { GALLERY_MESSAGES } from "@/admin/forms/messages";
import { checkFieldsAsync, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import { videoGalleries, type GalleryVideo, type VideoGalleryDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia, needsAltText } from "../media/media";
import { draftEngine, editStatusOf } from "./draft-engine";
import { artistImage } from "./artist-image";
import { descriptionFromInput, isRealDate, MAX_DESCRIPTION } from "./fields";
import { withSlug } from "./slugs";
import { isVideoRef, parseVideoLink } from "./video-links";

/**
 * Video galleries (CONTEXT.md: Video gallery): videos embedded from YouTube
 * or Vimeo, or uploaded to the Artist's media library, in an order Editors
 * choose, with titles and descriptions. Shown on every Site of the Artist
 * (ADR 0001) once published; changes go to a Draft first
 * (src/content/draft-engine.ts).
 */

export type VideoGalleryRow = typeof videoGalleries.$inferSelect;

export type GalleryVideoInput = { source: string; ref: string; title: string; description: string; captions: string; /** "1979-12-10", or "" for none; missing means none. */ date?: string };

export type VideoGalleryDraftInput = {
  title: string;
  slug: string;
  date: string;
  description: string;
  cover: string;
  /** The gallery's videos in the order posted. */
  videos: GalleryVideoInput[];
  /** YouTube or Vimeo links to add at the end, one per line. */
  addLinks: string;
  /** Media ids of uploaded videos to add at the end, as chosen from the library. */
  addUploads: string[];
};

export const MAX_VIDEOS = 200;

/** The WebVTT captions files of a media library, as inspect.ts recognises them. */
export const CAPTIONS_CONTENT_TYPE = "text/vtt";

const engine = draftEngine<VideoGalleryRow, VideoGalleryDraft>({
  contentType: "video-gallery",
  table: videoGalleries,
  kind: "videoGallery",
  notFound: "video-gallery-not-found",
  slugIndex: "video_galleries_artist_slug_unique",
  liveDraft,
  async beforePublish(tx, artistId, draft) {
    // WCAG 1.2.2: uploaded videos go live only with captions. YouTube and Vimeo carry their own.
    const uncaptioned = draft.videos.findIndex((v) => v.source === "upload" && !v.captions);
    if (uncaptioned >= 0) throw new WorkspaceError("video-needs-captions", "videos", String(uncaptioned + 1));
    // WCAG 1.1.1: the cover goes live only once described (or marked decorative) in the media library.
    if (!draft.cover) return;
    const found = await loadArtistMedia(tx, artistId, [draft.cover]);
    if ([...found.values()].some(needsAltText)) throw new WorkspaceError("image-needs-alt");
  },
});

/** The Artist's Video galleries for the admin list, newest date first, with how many videos each has. */
export async function listVideoGalleries(db: Db, actor: Actor, artistId: string, options: { page?: PageRequest; filter?: ListFilter } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { page, filter = {} } = options;
  const shownDate = sql`coalesce((${videoGalleries.draft}->>'date')::date, ${videoGalleries.date})`;
  // Counted in the database, so the list never reads every gallery's videos.
  const shownTitle = sql`coalesce(${videoGalleries.draft}->>'title', ${videoGalleries.title})`;
  const where = and(
    eq(videoGalleries.artistId, artistId),
    searchWhere(filter.q, shownTitle),
    contentStatusWhere(videoGalleries, "video-gallery", filter.status),
    yearWhere(filter.year, shownDate),
  );
  const order = contentOrder(sortOf(LIST_FILTERS["video-galleries"], filter), { date: shownDate, title: shownTitle, id: videoGalleries.id });
  return fetchPage(page, () => countRows(db, videoGalleries, where), async (limit, offset) => {
    const rows = await limited(
      db
        .select({
          id: videoGalleries.id,
          title: sql<string>`coalesce(${videoGalleries.draft}->>'title', ${videoGalleries.title})`,
          date: sql<string>`${shownDate}::text`,
          videoCount: sql<number>`jsonb_array_length(coalesce(${videoGalleries.draft}->'videos', ${videoGalleries.videos}))::int`,
          publishedAt: videoGalleries.publishedAt,
          hasDraft: sql<boolean>`${videoGalleries.draft} is not null`,
        })
        .from(videoGalleries)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    );
    return rows.map(({ publishedAt, hasDraft, ...row }) => ({ ...row, editStatus: editStatusOf({ publishedAt, draft: hasDraft || null }) }));
  });
}

/** Start a Video gallery from its title and date: a Draft with no videos yet. */
export async function createVideoGallery(db: Db, actor: Actor, artistId: string, input: { title: string; date: string }) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await videoGalleryFieldsFromInput(db, artistId, { ...input, slug: "", description: "", cover: "", videos: [], addLinks: "", addUploads: [] });
  return engine.create(db, actor, artistId, fields, { slugTyped: false });
}

/** Add a whole Video gallery at once, as a Draft: how a spreadsheet import adds them. */
export async function createVideoGalleryFrom(db: Db, actor: Actor, artistId: string, input: VideoGalleryDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await videoGalleryFieldsFromInput(db, artistId, input);
  return engine.create(db, actor, artistId, fields, { slugTyped: input.slug.trim() !== "" });
}

/** A Video gallery as its editor sees it: the Draft if there is one, else the live gallery. */
export const editableVideoGallery = engine.editable;

/** Save the form to the gallery's Draft. */
export async function saveVideoGalleryDraft(db: Db, actor: Actor, artistId: string, galleryId: string, input: VideoGalleryDraftInput) {
  // Checked before reading the form, which looks up the Artist's media; the engine checks again.
  await requireOnArtist(db, actor, artistId, "edit-content");
  await engine.save(db, actor, artistId, galleryId, await videoGalleryFieldsFromInput(db, artistId, input));
}

/** Make the gallery's Draft live on every Site of the Artist. Refused while its cover has no alt text. */
export const publishVideoGallery = engine.publish;
/** Take a gallery off every Site, keeping it as a Draft. */
export const unpublishVideoGallery = engine.unpublish;
/** Throw away a live gallery's unpublished changes. */
export const discardVideoGalleryDraft = engine.discard;
/** Delete a gallery for good, from every Site. Its uploaded videos stay in the media library. */
export const deleteVideoGallery = engine.remove;

/** The Artist whose galleries these are, for those who may manage them. */
export const videoGalleriesArtist = contentArtist;

/**
 * The form's values, checked. Links must name a YouTube or Vimeo video;
 * uploads must be the Artist's own videos, captions its own WebVTT files.
 * A video added twice is kept once.
 */
export async function videoGalleryFieldsFromInput(db: Pick<Db, "select">, artistId: string, input: VideoGalleryDraftInput): Promise<VideoGalleryDraft> {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = await checkFieldsAsync({
    title: () => need(CHECKS.title(input.title), "title"),
    date: () => need(CHECKS.requiredDate(input.date), "date", GALLERY_MESSAGES),
    description: () => descriptionFromInput(input.description),
    videos: () => galleryVideosFromInput(db, artistId, input),
    cover: () => artistImage(db, artistId, input.cover, "cover"),
    slug: () => need(CHECKS.slug(input.slug), "slug"),
  });
  return withSlug(fields);
}

/** The gallery's videos in order, then the links and uploads added; a video added twice is kept once. */
async function galleryVideosFromInput(db: Pick<Db, "select">, artistId: string, input: VideoGalleryDraftInput): Promise<GalleryVideo[]> {
  const added: GalleryVideoInput[] = [];
  for (const line of input.addLinks.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const video = parseVideoLink(line);
    if (!video) throw new WorkspaceError("video-link-invalid", "addLinks");
    added.push({ ...video, title: "", description: "", captions: "" });
  }
  for (const media of input.addUploads) added.push({ source: "upload", ref: media, title: "", description: "", captions: "" });

  // Each refusal names the video at fault by its place (1, 2, ...) in what is kept, for the editor to point at.
  const refuse = (code: "video-invalid" | "video-captions-invalid" | "video-date-invalid", place: number): never => {
    throw new WorkspaceError(code, "videos", String(place));
  };
  const rows: (GalleryVideo & { added: boolean })[] = [];
  const seen = new Set<string>();
  for (const [i, video] of [...input.videos, ...added].entries()) {
    const source = video.source;
    const ref = source === "upload" ? video.ref.trim().toLowerCase() : video.ref.trim();
    // A row with nothing in it (as a form can post) is no video.
    if (!ref) continue;
    const place = rows.length + 1;
    if (source !== "youtube" && source !== "vimeo" && source !== "upload") refuse("video-invalid", place);
    const key = `${source}:${ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (source !== "upload" && !isVideoRef(source as "youtube" | "vimeo", ref)) refuse("video-invalid", place);
    const videoTitle = video.title.trim();
    const videoDescription = video.description.trim();
    if (videoTitle.length > 200 || videoDescription.length > MAX_DESCRIPTION) refuse("video-invalid", place);
    const videoDate = (video.date ?? "").trim();
    if (videoDate && !isRealDate(videoDate)) refuse("video-date-invalid", place);
    const captions = video.captions.trim().toLowerCase() || null;
    if (captions && source !== "upload") refuse("video-captions-invalid", place);
    rows.push({ source: source as GalleryVideo["source"], ref, title: videoTitle, description: videoDescription, date: videoDate, captions, added: i >= input.videos.length });
  }
  if (rows.length > MAX_VIDEOS) throw new WorkspaceError("gallery-too-many-videos", "videos");

  const uploads = rows.filter((v) => v.source === "upload");
  const wanted = uploads.flatMap((v) => (v.captions ? [v.ref, v.captions] : [v.ref]));
  const found = await loadArtistMedia(db, artistId, wanted);
  const isKind = (id: string, kind: "image" | "video") => isUuid(id) && found.get(id)?.kind === kind;
  const videos: GalleryVideo[] = [];
  for (const { added: justAdded, ...video } of rows) {
    if (video.source === "upload") {
      // A video already in the gallery but since deleted from the media library drops out, as it does on Sites.
      if (!justAdded && !found.has(video.ref)) continue;
      // Only the Artist's own media: anything else would never show on its Sites.
      if (!isKind(video.ref, "video")) refuse("video-invalid", videos.length + 1);
      if (video.captions && found.get(video.captions)?.contentType !== CAPTIONS_CONTENT_TYPE) refuse("video-captions-invalid", videos.length + 1);
    }
    videos.push(video);
  }
  return videos;
}

function liveDraft(row: VideoGalleryRow): VideoGalleryDraft {
  return { slug: row.slug, title: row.title, date: row.date, description: row.description, cover: row.cover, videos: row.videos };
}
