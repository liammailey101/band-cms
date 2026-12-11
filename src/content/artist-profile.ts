import { eq } from "drizzle-orm";
import type { RichTextBlock } from "../components/rich-text";
import type { Db } from "../db/client";
import { artistProfiles, artists, type ArtistLink, type BookingContact } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { richTextFromInput } from "./rich-text-input";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia, needsAltText } from "../media/media";
import { log } from "../observability/log";
import { isLink, linesOf } from "./fields";

/**
 * The Artist profile (CONTEXT.md: Artist profile): bios, logo, hero images,
 * genre, social and supporter links, and the press kit extras (press photos,
 * tech rider, booking contact). One per Artist, shown on all its Sites
 * (ADR 0001). Saving makes it live at once: it has no Draft.
 */

export type ArtistProfile = {
  name: string;
  shortBio: string;
  longBio: RichTextBlock[];
  genre: string;
  logo: string | null;
  heroImages: string[];
  socialLinks: ArtistLink[];
  supporterLinks: ArtistLink[];
  pressPhotos: string[];
  techRider: string | null;
  booking: BookingContact;
};

export type ArtistProfileInput = {
  shortBio: string;
  /** As typed: paragraphs separated by blank lines, "## " for headings. */
  longBio: string;
  genre: string;
  logo: string;
  heroImages: string[];
  /** One https address per line. */
  socialLinks: string;
  /** One "Name | https://address" per line. */
  supporterLinks: string;
  pressPhotos: string[];
  techRider: string;
  bookingName: string;
  bookingEmail: string;
  bookingPhone: string;
};

const MAX_IMAGES = 20;

/** Names for the social sites fans know, by host; any other link is named by its host. */
const SOCIAL_SITES: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(facebook|fb)\.com$/, "Facebook"],
  [/(^|\.)(x|twitter)\.com$/, "X"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)spotify\.com$/, "Spotify"],
  [/(^|\.)music\.apple\.com$/, "Apple Music"],
  [/(^|\.)bandcamp\.com$/, "Bandcamp"],
  [/(^|\.)soundcloud\.com$/, "SoundCloud"],
  [/(^|\.)threads\.(net|com)$/, "Threads"],
  [/(^|\.)bsky\.app$/, "Bluesky"],
  [/(^|\.)deezer\.com$/, "Deezer"],
  [/(^|\.)tidal\.com$/, "TIDAL"],
];

/** The name a social link shows, such as "Instagram", from its address. */
export function socialLinkLabel(url: string) {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  return SOCIAL_SITES.find(([pattern]) => pattern.test(host))?.[1] ?? host;
}

const EMPTY_BOOKING: BookingContact = { name: "", email: "", phone: "" };

/** The Artist's profile as Sites show it, read without a login; an empty one when never saved. */
/** The Artist's name as Sites show it; "" if it has gone. */
export async function artistNameOf(db: Pick<Db, "select">, artistId: string): Promise<string> {
  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, artistId));
  return artist?.name ?? "";
}

export async function liveArtistProfile(db: Pick<Db, "select">, artistId: string): Promise<ArtistProfile | null> {
  const [row] = await db
    .select({ name: artists.name, profile: artistProfiles })
    .from(artists)
    .leftJoin(artistProfiles, eq(artistProfiles.artistId, artists.id))
    .where(eq(artists.id, artistId));
  if (!row) return null;
  const p = row.profile;
  return {
    name: row.name,
    shortBio: p?.shortBio ?? "",
    longBio: (p?.longBio ?? []) as RichTextBlock[],
    genre: p?.genre ?? "",
    logo: p?.logo ?? null,
    heroImages: p?.heroImages ?? [],
    socialLinks: p?.socialLinks ?? [],
    supporterLinks: p?.supporterLinks ?? [],
    pressPhotos: p?.pressPhotos ?? [],
    techRider: p?.techRider ?? null,
    booking: p?.booking ?? EMPTY_BOOKING,
  };
}

/**
 * The profile for its editor: Editors of the Artist, owners, and Artist
 * contributors whose changes need no Approval. Profile, Line-up and press
 * quotes go live as soon as they are saved, with no Draft to approve, so a
 * contributor who needs Approval cannot open them.
 */
export async function editableArtistProfile(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const profile = await liveArtistProfile(db, artistId);
  if (!profile) throw new WorkspaceError("artist-not-found");
  return { id: artistId, ...profile };
}

/**
 * Save the profile, live on every Site of the Artist at once. Images must be
 * the Artist's own and described (alt text or decorative), since they show
 * straight away; the tech rider must be one of its files.
 */
export async function saveArtistProfile(db: Db, actor: Actor, artistId: string, input: ArtistProfileInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const shortBio = input.shortBio.trim();
  if (shortBio.length > 500) throw new WorkspaceError("short-bio-too-long", "shortBio");
  if (input.longBio.length > 50_000) throw new WorkspaceError("body-too-long", "longBio");
  const longBio = richTextFromInput(input.longBio, "longBio");
  const genre = input.genre.trim();
  if (genre.length > 100) throw new WorkspaceError("genre-too-long", "genre");

  const socialLinks = linesOf(input.socialLinks, { maxLines: 20, maxLength: 500 }, "profile-social-links-invalid", "socialLinks").map((url) => {
    if (!isLink(url)) throw new WorkspaceError("profile-social-links-invalid", "socialLinks");
    return { label: socialLinkLabel(url), url };
  });
  const supporterLinks = linesOf(input.supporterLinks, { maxLines: 20, maxLength: 700 }, "profile-supporter-links-invalid", "supporterLinks").map((line) => {
    const split = line.indexOf("|");
    const label = split < 0 ? "" : line.slice(0, split).trim();
    const url = split < 0 ? "" : line.slice(split + 1).trim();
    if (!label || label.length > 100 || !isLink(url)) throw new WorkspaceError("profile-supporter-links-invalid", "supporterLinks");
    return { label, url };
  });

  const booking = { name: input.bookingName.trim(), email: input.bookingEmail.trim(), phone: input.bookingPhone.trim() };
  if (booking.name.length > 200) throw new WorkspaceError("booking-invalid", "bookingName");
  if (booking.email && (booking.email.length > 254 || !/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(booking.email))) {
    throw new WorkspaceError("booking-invalid", "bookingEmail");
  }
  if (booking.phone && !/^[+\d][\d\s()-]{4,29}$/.test(booking.phone)) throw new WorkspaceError("booking-invalid", "bookingPhone");

  const ids = (list: string[]) => [...new Set(list.map((id) => id.trim().toLowerCase()).filter(Boolean))];
  const heroImages = ids(input.heroImages);
  const pressPhotos = ids(input.pressPhotos);
  if (heroImages.length > MAX_IMAGES) throw new WorkspaceError("profile-too-many-images", "heroImages");
  if (pressPhotos.length > MAX_IMAGES) throw new WorkspaceError("profile-too-many-images", "pressPhotos");
  const logo = input.logo.trim().toLowerCase() || null;
  const techRider = input.techRider.trim().toLowerCase() || null;

  const found = await loadArtistMedia(db, artistId, [...heroImages, ...pressPhotos, ...(logo ? [logo] : []), ...(techRider ? [techRider] : [])]);
  const checkImages = (list: string[], field: string) => {
    for (const id of list) {
      const item = isUuid(id) ? found.get(id) : undefined;
      if (item?.kind !== "image") throw new WorkspaceError("media-not-found", field);
      // WCAG 1.1.1: the profile is live at once, so its images must already be described.
      if (needsAltText(item)) throw new WorkspaceError("image-needs-alt", field);
    }
  };
  checkImages(logo ? [logo] : [], "logo");
  checkImages(heroImages, "heroImages");
  checkImages(pressPhotos, "pressPhotos");
  if (techRider && found.get(techRider)?.kind !== "file") throw new WorkspaceError("media-not-found", "techRider");

  const values = { shortBio, longBio, genre, logo, heroImages, socialLinks, supporterLinks, pressPhotos, techRider, booking, updatedAt: new Date() };
  await db
    .insert(artistProfiles)
    .values({ artistId, ...values })
    .onConflictDoUpdate({ target: artistProfiles.artistId, set: values });
  log.info("profile.saved", { artistId });
}
