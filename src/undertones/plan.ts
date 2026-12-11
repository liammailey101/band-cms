import { createHash } from "node:crypto";
import { textFromBlocks } from "../components/rich-text-format";
import { releaseType, type StreamingService } from "../db/schema";
import type { GigDraftInput } from "../content/gigs";
import type { NewsDraftInput } from "../content/news";
import type { PhotoGalleryDraftInput } from "../content/photo-galleries";
import type { ReleaseDraftInput } from "../content/releases";
import type { VideoGalleryDraftInput } from "../content/video-galleries";
import { parseVideoLink } from "../content/video-links";
import { blocksFromLexical, hasLinks, textFromLexical } from "./lexical";
import type { SourceVideo, UndertonesSnapshot } from "./source";

/**
 * The Undertones migration worked out before anything is written: each old
 * item as the form values Band CMS's own checks take (so it can hold nothing
 * an Editor couldn't make), with an id that is the same on every run so a
 * second run finds what the first added. Pure, so it is tested without
 * either database.
 */

export type Planned<Input> = { id: string; sourceId: number; publishedAt: Date | null; input: Input };

export type PlannedMedia = { id: string; sourceId: number; filename: string; altText: string };

export type MigrationPlan = {
  media: PlannedMedia[];
  news: Planned<NewsDraftInput>[];
  gigs: Planned<GigDraftInput>[];
  releases: Planned<ReleaseDraftInput>[];
  photoGalleries: Planned<PhotoGalleryDraftInput>[];
  videoGalleries: Planned<VideoGalleryDraftInput>[];
  profile: { socialLinks: string[]; pressPhotos: string[] };
  /** What the old site had that Band CMS has no place for, in words for the report. */
  notCarried: string[];
};

/** A name-based (version 5 style) UUID for one old item, per Artist. */
export function migrationId(artistId: string, kind: string, sourceId: number) {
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
  const id = (kind: string, sourceId: number) => migrationId(artistId, kind, sourceId);
  const mediaRef = (sourceId: number | null) => (sourceId === null ? "" : id("media", sourceId));
  const live = (status: string, when: string | null) => (status === "published" && when ? new Date(when) : null);
  const mediaById = new Map(source.media.map((m) => [m.id, m]));
  const notCarried: string[] = [];

  const media = source.media.map((m) => ({ id: id("media", m.id), sourceId: m.id, filename: m.filename, altText: m.alt.trim() }));

  const news = source.articles.map((a) => ({
    id: id("news", a.id),
    sourceId: a.id,
    publishedAt: live(a.status, a.date),
    input: { title: a.title, slug: a.slug, summary: a.excerpt ?? "", body: textFromBlocks(blocksFromLexical(a.body)), coverImage: mediaRef(a.coverImageId), tags: "" },
  }));
  const authors = source.articles.filter((a) => a.authorName?.trim());
  if (authors.length) notCarried.push(`The author name on ${plural(authors.length, "News post")} (${authors.map((a) => `"${a.title}"`).join(", ")}): News posts have no author.`);
  const linked = source.articles.filter((a) => hasLinks(a.body));
  if (linked.length) notCarried.push(`Link addresses in ${plural(linked.length, "News post")}: the linked words are kept, but Band CMS rich text has no links.`);

  const gigs = source.shows.map((s) => {
    const status = s.showStatus === "sold_out" ? "sold-out" : s.showStatus === "cancelled" ? "cancelled" : s.showStatus === "upcoming" && !s.ticketUrl ? "tickets-soon" : "on-sale";
    return {
      id: id("gig", s.id),
      sourceId: s.id,
      publishedAt: live(s.status, s.createdAt),
      input: {
        slug: s.slug,
        date: dayOf(s.date),
        time: "",
        venue: s.venue,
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

  const songs = new Map<string, { writers: string | null; about: string | null }>();
  const releases = source.releases.map((r) => {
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
      if (t.song) songs.set(t.song.title, { writers: t.song.writers, about: t.song.about });
      const lyrics = t.song?.publishLyrics ? t.song.lyricsPlain?.trim() || textFromLexical(t.song.lyrics) : "";
      return { title: (t.title?.trim() || t.song?.title) ?? "", length: "", lyrics };
    });
    if (!r.releaseDate) notCarried.push(`A release date for "${r.title}": none was given, so the day it was added is used.`);
    return {
      id: id("release", r.id),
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
  const described = [...songs.values()].filter((s) => s.writers?.trim() || s.about?.trim()).length;
  if (described) notCarried.push(`The old site's song pages (/music/songs/...): writers and "about" text for ${plural(described, "song")}. Lyrics are kept on each Release's tracks.`);

  const photoGalleries = source.albums.map((a) => ({
    id: id("photo-gallery", a.id),
    sourceId: a.id,
    publishedAt: live(a.status, a.createdAt),
    input: {
      title: a.title,
      slug: a.slug,
      date: dateInTitle(a.title) ?? dayOf(a.createdAt),
      cover: mediaRef(a.coverPhotoId),
      photos: a.photoIds.map((p) => ({ media: id("media", p), caption: mediaById.get(p)?.caption?.trim() ?? "", credit: mediaById.get(p)?.credit?.trim() ?? "" })),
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
  const gallery = (sourceId: number, title: string, slug: string, description: string, date: string, publishedAt: Date | null, videos: SourceVideo[]) => ({
    id: id("video-gallery", sourceId),
    sourceId,
    publishedAt,
    input: { title, slug, date, description, cover: "", videos: videoRows(videos), addLinks: "", addUploads: [] },
  });
  const videoGalleries = source.videoSections.map((s) => gallery(s.id, s.title, s.slug, s.description ?? "", dayOf(s.createdAt), live(s.status, s.createdAt), s.videos));
  if (source.looseVideos.length) {
    // Shown nowhere on the old site, so kept unpublished rather than lost.
    videoGalleries.push(gallery(0, "Videos not in a section", "videos-not-in-a-section", "", dayOf(new Date().toISOString()), null, source.looseVideos));
  }
  const dated = [...source.videoSections.flatMap((s) => s.videos), ...source.looseVideos].filter((v) => v.date).length;
  if (dated) notCarried.push(`The dates of ${plural(dated, "video")}: videos in a Video gallery have none.`);

  return {
    media,
    news,
    gigs,
    releases,
    photoGalleries,
    videoGalleries,
    profile: { socialLinks: source.socialLinks.map((l) => l.url), pressPhotos: source.pressPhotoIds.map((p) => id("media", p)) },
    notCarried,
  };
}
