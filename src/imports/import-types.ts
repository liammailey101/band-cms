import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { GIG_STATUS_LABELS } from "../content/gig-names";
import { createGig, gigFieldsFromInput, publishGig } from "../content/gigs";
import { createNewsPostFrom, newsFieldsFromInput, publishNewsPost } from "../content/news";
import { createPhotoGalleryFrom, galleryFieldsFromInput, publishPhotoGallery } from "../content/photo-galleries";
import { RELEASE_TYPE_LABELS, STREAMING_SERVICE_LABELS } from "../content/release-names";
import { createRelease, publishRelease, releaseFieldsFromInput } from "../content/releases";
import { createSong, publishSong, songFieldsFromInput } from "../content/songs";
import { createVideoGalleryFrom, publishVideoGallery, videoGalleryFieldsFromInput } from "../content/video-galleries";
import type { Db } from "../db/client";
import { STREAMING_SERVICES, type ContentType, type MediaKind } from "../db/schema";
import { importDate, importTime, listOf } from "./import-values";

/**
 * What a spreadsheet import (CONTEXT.md: Content import) can fill in for each
 * Content type, and how one row becomes one item: the columns it reads, each
 * with the names it is matched by, then the Content type's own checks and
 * create and publish, exactly as the admin's forms use them. Images are named
 * by their file name (or title) in the Artist's media library.
 */

/** One thing a row can fill in. `aliases` are header names it is matched to, besides its label. */
export type ImportField = { key: string; label: string; required?: boolean; hint?: string; aliases?: string[] };

/** A row's values, by field key. */
export type ImportValues = Record<string, string>;

/** The Artist's media library by lower-case file name and title. */
export type MediaByName = Map<string, { id: string; kind: MediaKind }>;

type Definition<Input> = {
  fields: ImportField[];
  /** The row as the Content type's form input; refuses images not in the library. */
  toInput(values: ImportValues, media: MediaByName): Input;
  /** The Content type's own checks, without saving. */
  check(db: Db, artistId: string, input: Input): Promise<unknown>;
  create(db: Db, actor: Actor, artistId: string, input: Input): Promise<{ id: string }>;
  publish(db: Db, actor: Actor, artistId: string, id: string, values: ImportValues): Promise<unknown>;
  /** The import field a form field's refusal is about, where their names differ. */
  fieldOf?: Record<string, string>;
};

/** An image named in the row, as its media id: by file name or title in the library. */
function image(media: MediaByName, name: string, field: string) {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return "";
  const found = media.get(wanted);
  if (!found || found.kind !== "image") throw new WorkspaceError("import-image-missing", field);
  return found.id;
}

/** An audio file named in the row, as its media id: by file name or title in the library. */
function audio(media: MediaByName, name: string, field: string) {
  const found = media.get(name.trim().toLowerCase());
  if (!found || found.kind !== "audio") throw new WorkspaceError("import-audio-missing", field);
  return found.id;
}

const TRACK_LENGTH_TEXT = /^(?:\d{1,2}:)?\d{1,2}:\d{2}$/;
const CLIP_WORDS = new Set(["clip", "preview", "sample"]);
const FULL_WORDS = new Set(["full", "whole", "whole track", "full track"]);

const AUDIO_FILE_NAME = /\.(?:mp3|m4a|wav|flac)$/i;

/**
 * One track as "Title | 2:27 | file.mp3 | clip": after the title, in any
 * order, a length, an audio file's name in the library, and clip (or full).
 * Read from the end, so a title may itself hold "|". A part that looks like
 * an audio file's name but is not in the library is refused.
 */
function importTrack(media: MediaByName, line: string) {
  const parts = line.split("|").map((part) => part.trim());
  const track = { title: "", length: "", lyrics: "", audio: "", audioPart: "full" };
  while (parts.length > 1) {
    const part = parts[parts.length - 1]!;
    const word = part.toLowerCase();
    const found = media.get(word);
    if (!part) {
      // An empty part, such as a trailing "|", says nothing.
    } else if (TRACK_LENGTH_TEXT.test(part) && !track.length) track.length = part;
    else if (CLIP_WORDS.has(word)) track.audioPart = "clip";
    else if (FULL_WORDS.has(word)) track.audioPart = "full";
    else if (!track.audio && (found?.kind === "audio" || AUDIO_FILE_NAME.test(part))) track.audio = audio(media, part, "tracks");
    else break;
    parts.pop();
  }
  track.title = parts.join(" | ");
  return track;
}

/** A label or stored value from a list of choices, matched loosely; "" when empty, the text itself when it matches none (so the checks refuse it). */
function choice(labels: Record<string, string>, text: string, fallback: string) {
  const wanted = text.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!wanted) return fallback;
  const found = Object.entries(labels).find(([value, label]) => value === wanted || label.toLowerCase().replace(/\s+/g, "-") === wanted);
  return found ? found[0] : text;
}

/** A News post's date as its go-live time (midday UK, so the day is right in summer and winter), or null if empty or unreadable. */
function newsGoLiveAt(text: string) {
  const day = importDate(text);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T12:00:00Z`) : null;
}

const slugField: ImportField = { key: "slug", label: "URL name", hint: "Made from the other columns when left empty.", aliases: ["slug", "url", "permalink"] };

const gig: Definition<Parameters<typeof createGig>[3]> = {
  fields: [
    { key: "date", label: "Date", required: true, hint: "Such as 2026-12-10 or 10/12/2026 (day first).", aliases: ["gig date", "show date", "day"] },
    { key: "time", label: "Time", hint: "Such as 20:30 or 8.30pm.", aliases: ["doors", "start", "start time", "show time"] },
    { key: "venue", label: "Venue", required: true, aliases: ["place", "location"] },
    { key: "city", label: "City", aliases: ["town"] },
    { key: "country", label: "Country" },
    { key: "ticketUrl", label: "Ticket link", aliases: ["tickets", "ticket url", "ticket link", "buy tickets"] },
    { key: "status", label: "Status", hint: `${Object.values(GIG_STATUS_LABELS).join(", ")}. When left empty: On sale with a ticket link, otherwise Tickets soon.`, aliases: ["ticket status"] },
    { key: "supportActs", label: "Support acts", hint: "Separated by semicolons or line breaks.", aliases: ["support", "with", "special guests"] },
    { key: "setList", label: "Set list", hint: "Songs separated by semicolons or line breaks.", aliases: ["setlist", "songs"] },
    { key: "galleryUrl", label: "Photo gallery link", aliases: ["gallery", "photos"] },
    slugField,
  ],
  toInput: (v) => ({
    slug: v.slug,
    date: importDate(v.date),
    time: importTime(v.time),
    venue: v.venue,
    city: v.city,
    // The UK when not given, as on the Gig form.
    country: v.country.trim() || "UK",
    ticketUrl: v.ticketUrl,
    // On sale needs a ticket link to be published (#121).
    status: choice(GIG_STATUS_LABELS, v.status, v.ticketUrl.trim() ? "on-sale" : "tickets-soon"),
    supportActs: listOf(v.supportActs).join("\n"),
    setList: listOf(v.setList).join("\n"),
    galleryUrl: v.galleryUrl,
  }),
  check: async (_db, _artistId, input) => gigFieldsFromInput(input),
  create: createGig,
  publish: (db, actor, artistId, id) => publishGig(db, actor, artistId, id),
};

const news: Definition<Parameters<typeof createNewsPostFrom>[3]> = {
  fields: [
    { key: "title", label: "Title", required: true, aliases: ["headline", "name"] },
    { key: "date", label: "Date", hint: "When it went (or goes) live, used when publishing. Today when left empty.", aliases: ["published", "publish date", "posted"] },
    { key: "summary", label: "Summary", aliases: ["excerpt", "intro", "standfirst"] },
    { key: "author", label: "Author", aliases: ["by", "byline", "writer"] },
    { key: "body", label: "Text", hint: "Blank lines start new paragraphs. Link words as [the words](https://example.com).", aliases: ["body", "content", "article", "story"] },
    { key: "coverImage", label: "Cover image", hint: "Its file name in the media library.", aliases: ["image", "cover", "photo", "picture"] },
    { key: "tags", label: "Tags", hint: "Separated by commas.", aliases: ["tag", "categories", "category"] },
    slugField,
  ],
  toInput: (v, media) => {
    if (v.date.trim() && newsGoLiveAt(v.date) === null) throw new WorkspaceError("import-date-invalid", "date");
    return { title: v.title, slug: v.slug, summary: v.summary, body: v.body, coverImage: image(media, v.coverImage, "coverImage"), tags: v.tags, author: v.author };
  },
  check: newsFieldsFromInput,
  create: createNewsPostFrom,
  publish: (db, actor, artistId, id, values) => publishNewsPost(db, actor, artistId, id, { goLiveAt: newsGoLiveAt(values.date) }),
};

const release: Definition<Parameters<typeof createRelease>[3]> = {
  fields: [
    { key: "title", label: "Title", required: true, aliases: ["name", "album", "release"] },
    { key: "type", label: "Type", hint: `${Object.values(RELEASE_TYPE_LABELS).join(", ")}. Album when left empty.`, aliases: ["format", "release type"] },
    { key: "releaseDate", label: "Release date", required: true, aliases: ["date", "released", "year"] },
    { key: "label", label: "Label", aliases: ["record label"] },
    { key: "artwork", label: "Artwork", hint: "Its file name in the media library.", aliases: ["cover", "image", "sleeve"] },
    {
      key: "tracks",
      label: "Tracks",
      hint: "Separated by semicolons or line breaks, each optionally with its length and an audio file's name in the media library, then clip if the audio is only a clip: Teenage Kicks | 2:27 | teenage-kicks.mp3.",
      aliases: ["tracklist", "track list", "songs"],
    },
    ...STREAMING_SERVICES.map((service) => ({ key: `stream-${service}`, label: STREAMING_SERVICE_LABELS[service], aliases: [service] })),
    { key: "buyLinks", label: "Buy links", hint: "Separated by line breaks, each as Shop name | https://….", aliases: ["buy", "shop links"] },
    { key: "smartLink", label: "Smart link", aliases: ["smartlink", "linkfire"] },
    { key: "preSaveLink", label: "Pre-save link", aliases: ["presave", "pre-save"] },
    { key: "story", label: "Story", aliases: ["description", "about", "notes"] },
    { key: "credits", label: "Credits" },
    { key: "personnel", label: "Personnel", hint: "Separated by line breaks, each as Name | role.", aliases: ["musicians", "line-up"] },
    slugField,
  ],
  toInput: (v, media) => ({
    title: v.title,
    slug: v.slug,
    type: choice(RELEASE_TYPE_LABELS, v.type, "album"),
    releaseDate: importDate(v.releaseDate, { yearMeans: "first-of-january" }),
    label: v.label,
    artwork: image(media, v.artwork, "artwork"),
    tracks: listOf(v.tracks).map((line) => importTrack(media, line)),
    streamingLinks: Object.fromEntries(STREAMING_SERVICES.map((service) => [service, v[`stream-${service}`] ?? ""])),
    buyLinks: v.buyLinks,
    smartLink: v.smartLink,
    preSaveLink: v.preSaveLink,
    story: v.story,
    credits: v.credits,
    personnel: v.personnel,
  }),
  check: releaseFieldsFromInput,
  create: createRelease,
  publish: (db, actor, artistId, id) => publishRelease(db, actor, artistId, id),
};

const photoGallery: Definition<Parameters<typeof createPhotoGalleryFrom>[3]> = {
  fields: [
    { key: "title", label: "Title", required: true, aliases: ["name", "gallery"] },
    { key: "date", label: "Date", required: true, aliases: ["taken", "event date"] },
    { key: "description", label: "Description", aliases: ["about", "notes"] },
    { key: "photos", label: "Photos", hint: "File names in the media library, separated by semicolons or line breaks.", aliases: ["images", "files", "pictures"] },
    { key: "cover", label: "Cover photo", hint: "Its file name in the media library. The first photo when left empty.", aliases: ["cover", "cover image"] },
    slugField,
  ],
  toInput: (v, media) => ({
    title: v.title,
    slug: v.slug,
    date: importDate(v.date),
    description: v.description,
    cover: image(media, v.cover, "cover"),
    photos: listOf(v.photos).map((name) => ({ media: image(media, name, "photos"), caption: "", credit: "" })),
    add: [],
  }),
  check: galleryFieldsFromInput,
  create: createPhotoGalleryFrom,
  publish: (db, actor, artistId, id) => publishPhotoGallery(db, actor, artistId, id),
};

const videoGallery: Definition<Parameters<typeof createVideoGalleryFrom>[3]> = {
  fields: [
    { key: "title", label: "Title", required: true, aliases: ["name", "gallery"] },
    { key: "date", label: "Date", required: true },
    { key: "description", label: "Description", aliases: ["about", "notes"] },
    { key: "videos", label: "Video links", hint: "YouTube or Vimeo links, separated by spaces, semicolons or line breaks.", aliases: ["videos", "links", "youtube", "vimeo"] },
    { key: "cover", label: "Cover image", hint: "Its file name in the media library.", aliases: ["cover", "thumbnail", "image"] },
    slugField,
  ],
  toInput: (v, media) => ({
    title: v.title,
    slug: v.slug,
    date: importDate(v.date),
    description: v.description,
    cover: image(media, v.cover, "cover"),
    videos: [],
    addLinks: listOf(v.videos, /[\s;]+/).join("\n"),
    addUploads: [],
  }),
  check: videoGalleryFieldsFromInput,
  create: createVideoGalleryFrom,
  publish: (db, actor, artistId, id) => publishVideoGallery(db, actor, artistId, id),
  fieldOf: { addLinks: "videos" },
};

const song: Definition<Parameters<typeof createSong>[3]> = {
  fields: [
    { key: "title", label: "Title", required: true, aliases: ["name", "song"] },
    { key: "writers", label: "Writers", aliases: ["writer", "written by", "songwriters", "composer"] },
    { key: "notes", label: "Notes", aliases: ["about", "story", "description"] },
    { key: "lyrics", label: "Lyrics", aliases: ["words"] },
    slugField,
  ],
  toInput: (v) => ({ title: v.title, slug: v.slug, writers: v.writers, notes: v.notes, lyrics: v.lyrics }),
  check: async (_db, _artistId, input) => songFieldsFromInput(input),
  create: createSong,
  publish: (db, actor, artistId, id) => publishSong(db, actor, artistId, id),
};

/** Every Content type's import, by Content type. */
export const IMPORT_TYPES: Record<ContentType, Definition<unknown>> = {
  gig,
  news,
  release,
  "photo-gallery": photoGallery,
  "video-gallery": videoGallery,
  song,
};
