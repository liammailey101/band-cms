import { createHash } from "node:crypto";
import { textFromBlocks } from "../components/rich-text-format";
import { releaseType, type StreamingService } from "../db/schema";
import type { GigDraftInput } from "../content/gigs";
import type { NewsDraftInput } from "../content/news";
import type { PhotoGalleryDraftInput } from "../content/photo-galleries";
import type { ReleaseDraftInput } from "../content/releases";
import type { SongDraftInput } from "../content/songs";
import type { VideoGalleryDraftInput } from "../content/video-galleries";
import { parseVideoLink } from "../content/video-links";
import { blocksFromLexical, canWriteLink, linksIn, textFromLexical } from "./lexical";
import type { SourceSong, SourceVideo, SourceVideoSection, UndertonesSnapshot } from "./source";

/**
 * The Undertones migration worked out before anything is written: each old
 * item as the form values Band CMS's own checks take (so it can hold nothing
 * an Editor couldn't make), with an id that is the same on every run so a
 * second run finds what the first added. Pure, so it is tested without
 * either database.
 */

/** The kinds of item the migration adds, each by its old id. */
export const ITEM_KINDS = ["media", "news", "gigs", "releases", "songs", "photoGalleries", "videoGalleries"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** The old id given to the gallery made for videos in no section, which has no old id of its own. */
export const LOOSE_VIDEOS_GALLERY = 0;

export type Planned<Input> = { id: string; sourceId: number; publishedAt: Date | null; input: Input };

/**
 * The old site's article sections kept as a News post tag, which a Site can
 * give its own Detail layout and address (#80): /tour-dates/reviews/... and
 * /rocking-humdingers-club/... on the rebuilt Undertones Site.
 */
/** A song's lyrics where the old site published them, else none. */
const publishedLyrics = (song: SourceSong) => (song.publishLyrics ? song.lyricsPlain?.trim() || textFromLexical(song.lyrics) : "");

const SECTION_TAGS: Record<string, string> = { "live-reviews": "live review", "rocking-humdingers-club": "club" };

/** A News post, with its body as a run from before Band CMS had links wrote it: its links' words only. */
export type PlannedNews = Planned<NewsDraftInput> & { bodyWithoutLinks: string };
export type PlannedMedia = { id: string; sourceId: number; filename: string; altText: string };

export type MigrationPlan = {
  media: PlannedMedia[];
  news: PlannedNews[];
  gigs: Planned<GigDraftInput>[];
  releases: Planned<ReleaseDraftInput>[];
  songs: Planned<SongDraftInput>[];
  photoGalleries: Planned<PhotoGalleryDraftInput>[];
  videoGalleries: Planned<VideoGalleryDraftInput>[];
  profile: { socialLinks: string[]; pressPhotos: string[] };
  /** What the old site had that Band CMS has no place for, in words for the report. */
  notCarried: string[];
};

/** A name-based (version 5 style) UUID for one old item, per Artist. */
export function migrationId(artistId: string, kind: ItemKind, sourceId: number) {
  const hash = createHash("sha1").update(`undertones:${artistId}:${kind}:${sourceId}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const ukDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
/** "1979-10-23": the day in the UK of an ISO time. */
const dayOf = (isoTime: string) => ukDay.format(new Date(isoTime));

const STREAMING_LABELS: Record<string, StreamingService> = {
  spotify: "spotify",
  "apple music": "apple-music",
  "youtube music": "youtube-music",
  "amazon music": "amazon-music",
  tidal: "tidal",
  deezer: "deezer",
  bandcamp: "bandcamp",
  soundcloud: "soundcloud",
};

function serviceOfLink(url: string): StreamingService | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host === "open.spotify.com") return "spotify";
  if (host === "music.apple.com") return "apple-music";
  if (host === "music.youtube.com") return "youtube-music";
  if (host === "music.amazon.com" || host === "music.amazon.co.uk") return "amazon-music";
  if (host.endsWith("tidal.com")) return "tidal";
  if (host.endsWith("deezer.com")) return "deezer";
  if (host.endsWith("bandcamp.com")) return "bandcamp";
  if (host.endsWith("soundcloud.com")) return "soundcloud";
  return null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** A gallery's date from its title, such as "Leopardstown 16th June 2011" or "Derry 1977"; null when it names none. */
function dateInTitle(title: string): string | null {
  const full = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s+((?:19|20)\d{2})\b/i.exec(title);
  const month = full ? MONTHS.indexOf(full[2].toLowerCase()) : -1;
  if (full && month >= 0) return `${full[3]}-${String(month + 1).padStart(2, "0")}-${full[1].padStart(2, "0")}`;
  const year = /\b((?:19|20)\d{2})\b/.exec(title);
  return year ? `${year[1]}-01-01` : null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function planMigration(artistId: string, source: UndertonesSnapshot): MigrationPlan {
  const id = (kind: ItemKind, sourceId: number) => migrationId(artistId, kind, sourceId);
  const mediaRef = (sourceId: number | null) => (sourceId === null ? "" : id("media", sourceId));
  const live = (status: string, when: string | null) => (status === "published" && when ? new Date(when) : null);
  const mediaById = new Map(source.media.map((m) => [m.id, m]));
  const notCarried: string[] = [];

  const media = source.media.map((m) => ({ id: id("media", m.id), sourceId: m.id, filename: m.filename, altText: m.alt.trim() }));

  const news = source.articles.map((a): PlannedNews => ({
    id: id("news", a.id),
    sourceId: a.id,
    // A live post the old site never dated is dated the day it was added, rather than taken off the site.
    publishedAt: live(a.status, a.date ?? a.createdAt),
    input: { title: a.title, slug: a.slug, summary: a.excerpt ?? "", body: textFromBlocks(blocksFromLexical(a.body)), coverImage: mediaRef(a.coverImageId), tags: SECTION_TAGS[a.category] ?? "" },
    bodyWithoutLinks: textFromBlocks(blocksFromLexical(a.body, "words only")),
  }));
  const authors = source.articles.filter((a) => a.authorName?.trim());
  if (authors.length) notCarried.push(`The author name on ${plural(authors.length, "News post")} (${authors.map((a) => `"${a.title}"`).join(", ")}): News posts have no author.`);
  const sections = new Map<string, number>();
  for (const a of source.articles) if (a.category !== "news" && !(a.category in SECTION_TAGS)) sections.set(a.category, (sections.get(a.category) ?? 0) + 1);
  for (const [section, n] of sections) notCarried.push(`The "${section}" section of ${plural(n, "article")}: they become News posts, and lose their old section's address.`);
  const refusedLinks = (body: unknown, where: string) => {
    for (const { words, address } of linksIn(body).filter((link) => !canWriteLink(link))) {
      notCarried.push(
        words.trim()
          ? `The link to ${address} in ${where}: Band CMS links only to web, email and Site addresses, so its words are kept.`
          : `The link to ${address} in ${where}: it has no words to link.`,
      );
    }
  };
  for (const a of source.articles) refusedLinks(a.body, `the News post "${a.slug}"`);

  const undated = source.shows.filter((s) => !s.date || !s.venue?.trim());
  for (const s of undated) notCarried.push(`The show "${s.slug}": it has no ${s.date ? "venue" : "date"}, which every Gig needs.`);
  const gigs = source.shows.filter((s) => !undated.includes(s)).map((s) => {
    // The old site's "past" needs no status: a Gig is in the archive once its date has passed.
    const status = s.showStatus === "sold_out" ? "sold-out" : s.showStatus === "cancelled" ? "cancelled" : s.showStatus === "upcoming" && !s.ticketUrl ? "tickets-soon" : "on-sale";
    return {
      id: id("gigs", s.id),
      sourceId: s.id,
      publishedAt: live(s.status, s.createdAt),
      input: {
        slug: s.slug,
        date: dayOf(s.date!),
        time: "",
        venue: s.venue!,
        city: s.city ?? "",
        country: s.country ?? "",
        ticketUrl: s.ticketUrl ?? "",
        status,
        supportActs: (s.support ?? "")
          .split(",")
          .map((act) => act.trim())
          .filter(Boolean)
          .join("\n"),
        setList: "",
        galleryUrl: "",
      },
    };
  });
  const noted = source.shows.filter((s) => s.notes?.trim()).length;
  if (noted) notCarried.push(`Notes ("About the show") on ${plural(noted, "Gig")}: Gigs have no notes, and the old site never showed them.`);

  const releases = source.releases.map((r) => {
    refusedLinks(r.story, `the story of the Release "${r.title}"`);
    const streamingLinks: Partial<Record<StreamingService, string>> = {};
    for (const link of r.streamingLinks) {
      const service = STREAMING_LABELS[link.label.trim().toLowerCase()] ?? serviceOfLink(link.url);
      if (service && !streamingLinks[service]) streamingLinks[service] = link.url;
      else if (!service) notCarried.push(`The ${link.label} link on the Release "${r.title}" (${link.url}): not a streaming service Band CMS lists.`);
    }
    const playerService = r.player ? serviceOfLink(r.player) : null;
    if (r.player && playerService && !streamingLinks[playerService]) streamingLinks[playerService] = r.player;
    else if (r.player && !playerService) notCarried.push(`The player link on the Release "${r.title}" (${r.player}).`);

    const tracks = r.tracks.map((t) => {
      return { title: (t.title?.trim() || t.song?.title) ?? "", length: "", lyrics: t.song ? publishedLyrics(t.song) : "" };
    });
    if (!r.releaseDate) notCarried.push(`A release date for "${r.title}": none was given, so the day it was added is used.`);
    return {
      id: id("releases", r.id),
      sourceId: r.id,
      publishedAt: live(r.status, r.createdAt),
      input: {
        title: r.title,
        slug: r.slug,
        type: (releaseType.enumValues as readonly string[]).includes(r.type) ? r.type : "other",
        releaseDate: dayOf(r.releaseDate ?? r.createdAt),
        label: r.recordLabel ?? "",
        artwork: mediaRef(r.coverArtId),
        tracks,
        streamingLinks,
        buyLinks: "",
        smartLink: "",
        preSaveLink: "",
        story: textFromBlocks(blocksFromLexical(r.story)),
        credits: r.credits ?? "",
        personnel: "",
      },
    };
  });

  // Live from the day they were added: the old site had no drafts of songs. A Release's tracks link to the Song of the same title.
  const songs = source.songs.map((s) => ({
    id: id("songs", s.id),
    sourceId: s.id,
    publishedAt: new Date(s.createdAt),
    input: { title: s.title, slug: s.slug, writers: s.writers?.trim() ?? "", notes: s.about?.trim() ?? "", lyrics: publishedLyrics(s) },
  }));

  const photoGalleries = source.albums.map((a) => ({
    id: id("photoGalleries", a.id),
    sourceId: a.id,
    publishedAt: live(a.status, a.createdAt),
    input: {
      title: a.title,
      slug: a.slug,
      date: dateInTitle(a.title) ?? dayOf(a.createdAt),
      cover: mediaRef(a.coverPhotoId),
      photos: a.photoIds.map((p) => {
        const photo = mediaById.get(p);
        return { media: id("media", p), caption: photo?.caption?.trim() ?? "", credit: photo?.credit?.trim() ?? "" };
      }),
      add: [],
    },
  }));
  for (const a of source.albums.filter((a) => a.description?.trim())) notCarried.push(`The description of the photo album "${a.title}": Photo galleries have none.`);

  const videoRows = (videos: SourceVideo[]) =>
    videos.flatMap((v) => {
      const video = parseVideoLink(v.youtubeUrl);
      if (!video) {
        notCarried.push(`The video "${v.title}" (${v.youtubeUrl}): not a YouTube or Vimeo link.`);
        return [];
      }
      return [{ ...video, title: v.title, description: v.description ?? "", captions: "" }];
    });
  const gallery = (section: Pick<SourceVideoSection, "id" | "title" | "slug" | "videos"> & { description: string; date: string; publishedAt: Date | null }) => ({
    id: id("videoGalleries", section.id),
    sourceId: section.id,
    publishedAt: section.publishedAt,
    input: { title: section.title, slug: section.slug, date: section.date, description: section.description, cover: "", videos: videoRows(section.videos), addLinks: "", addUploads: [] },
  });
  const videoGalleries = source.videoSections.map((s) =>
    gallery({ ...s, description: s.description ?? "", date: dayOf(s.createdAt), publishedAt: live(s.status, s.createdAt) }),
  );
  if (source.looseVideos.length) {
    // Shown nowhere on the old site, so kept unpublished rather than lost.
    const today = dayOf(new Date().toISOString());
    videoGalleries.push(
      gallery({ id: LOOSE_VIDEOS_GALLERY, title: "Videos not in a section", slug: "videos-not-in-a-section", description: "", date: today, publishedAt: null, videos: source.looseVideos }),
    );
  }
  const dated = [...source.videoSections.flatMap((s) => s.videos), ...source.looseVideos].filter((v) => v.date).length;
  if (dated) notCarried.push(`The dates of ${plural(dated, "video")}: videos in a Video gallery have none.`);

  const u = source.unread;
  if (u.members) notCarried.push(`${plural(u.members, "club member")}: not copied, as agreed.`);
  if (u.memories) notCarried.push(`${plural(u.memories, "fan story", "fan stories")}: not copied, since their club members are not.`);
  if (u.creditUrls) notCarried.push(`Photographer links on ${plural(u.creditUrls, "photo")}: only the credit's words are kept.`);
  if (u.presales) notCarried.push(`Presale codes or links on ${plural(u.presales, "show")}: add them as Presale codes by hand.`);
  if (u.liveReviews) notCarried.push(`The live review linked from ${plural(u.liveReviews, "show")}.`);
  if (u.photoAlbums) notCarried.push(`The photo album linked from ${plural(u.photoAlbums, "show")}: set each Gig's gallery link by hand.`);
  if (u.pressKitFiles) notCarried.push(`${plural(u.pressKitFiles, "press kit file")} (logo pack, one-sheet).`);
  notCarried.push(
    `Pages rather than Content: the home page, the Rocking Humdingers Club page${u.legalPages ? ", privacy and terms" : ""}, the announcement bar and the contact page's settings, rebuilt as Pages and the Site frame (#35).`,
  );

  return {
    media,
    news,
    gigs,
    releases,
    songs,
    photoGalleries,
    videoGalleries,
    profile: { socialLinks: source.socialLinks.map((l) => l.url), pressPhotos: source.pressPhotoIds.map((p) => id("media", p)) },
    notCarried,
  };
}
