import { eq } from "drizzle-orm";
import { checkFields, FormProblems } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import type { RichTextBlock } from "../components/rich-text";
import type { Db } from "../db/client";
import { artistProfiles, artists, type ArtistLink, type BookingContact } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { richTextFromInput } from "./rich-text-input";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia } from "../media/media";
import { mediaProblemsOf } from "./publish-rules";
import { log } from "../observability/log";
import { linesOf } from "./fields";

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
  [/(^|\.)(bandsintown\.com|bnds\.us)$/, "Bandsintown"],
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
  const ids = (list: string[]) => [...new Set(list.map((id) => id.trim().toLowerCase()).filter(Boolean))];
  const heroIds = ids(input.heroImages);
  const pressIds = ids(input.pressPhotos);
  const logoId = input.logo.trim().toLowerCase() || null;
  const riderId = input.techRider.trim().toLowerCase() || null;
  // Ids that are not UUIDs are left out by the lookup, and so refused below.
  const found = await loadArtistMedia(db, artistId, [...heroIds, ...pressIds, ...(logoId ? [logoId] : []), ...(riderId ? [riderId] : [])]);
  // WCAG 1.1.1: the profile is live at once, so its images must already be described (and tagged, #121).
  const notReady = await mediaProblemsOf(db, artistId, [
    { field: "logo", ids: logoId ? [logoId] : [] },
    { field: "heroImages", ids: heroIds },
    { field: "pressPhotos", ids: pressIds },
  ]);
  const images = (list: string[], field: string) => {
    if (list.length > MAX_IMAGES) throw new WorkspaceError("profile-too-many-images", field);
    if (list.some((id) => found.get(id)?.kind !== "image")) throw new WorkspaceError("media-not-found", field);
    const problems = notReady.filter((p) => p.field === field);
    if (problems.length > 0) throw new FormProblems(problems);
    return list;
  };
  const link = (url: string) => {
    const checked = CHECKS.link(url);
    return checked.ok && checked.value ? checked.value : null;
  };

  // Every field is checked, so a refused form lists all its problems at once.
  const { bookingName, bookingEmail, bookingPhone, ...fields } = checkFields({
    shortBio: () => {
      const shortBio = input.shortBio.trim();
      if (shortBio.length > 500) throw new WorkspaceError("short-bio-too-long", "shortBio");
      return shortBio;
    },
    longBio: () => {
      if (input.longBio.length > 50_000) throw new WorkspaceError("body-too-long", "longBio");
      return richTextFromInput(input.longBio, "longBio");
    },
    genre: () => {
      const genre = input.genre.trim();
      if (genre.length > 100) throw new WorkspaceError("genre-too-long", "genre");
      return genre;
    },
    logo: () => images(logoId ? [logoId] : [], "logo")[0] ?? null,
    socialLinks: () =>
      linesOf(input.socialLinks, { maxLines: 20, maxLength: 500 }, "profile-social-links-invalid", "socialLinks").map((line) => {
        const url = link(line);
        if (!url) throw new WorkspaceError("profile-social-links-invalid", "socialLinks");
        return { label: socialLinkLabel(url), url };
      }),
    supporterLinks: () =>
      linesOf(input.supporterLinks, { maxLines: 20, maxLength: 700 }, "profile-supporter-links-invalid", "supporterLinks").map((line) => {
        const split = line.indexOf("|");
        const label = split < 0 ? "" : line.slice(0, split).trim();
        const url = split < 0 ? null : link(line.slice(split + 1));
        if (!label || label.length > 100 || !url) throw new WorkspaceError("profile-supporter-links-invalid", "supporterLinks");
        return { label, url };
      }),
    // In the order the page shows them: hero images come after the links, press photos start the press kit.
    heroImages: () => images(heroIds, "heroImages"),
    pressPhotos: () => images(pressIds, "pressPhotos"),
    techRider: () => {
      if (riderId && found.get(riderId)?.kind !== "file") throw new WorkspaceError("media-not-found", "techRider");
      return riderId;
    },
    bookingName: () => {
      const name = input.bookingName.trim();
      if (name.length > 200) throw new WorkspaceError("booking-invalid", "bookingName");
      return name;
    },
    bookingEmail: () => {
      const email = input.bookingEmail.trim();
      if (email && (email.length > 254 || !/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email))) throw new WorkspaceError("booking-invalid", "bookingEmail");
      return email;
    },
    bookingPhone: () => {
      const phone = input.bookingPhone.trim();
      if (phone && !/^[+\d][\d\s()-]{4,29}$/.test(phone)) throw new WorkspaceError("booking-invalid", "bookingPhone");
      return phone;
    },
  });
  const { shortBio, longBio, genre, logo, heroImages, socialLinks, supporterLinks, pressPhotos, techRider } = fields;
  const booking = { name: bookingName, email: bookingEmail, phone: bookingPhone };

  const values = { shortBio, longBio, genre, logo, heroImages, socialLinks, supporterLinks, pressPhotos, techRider, booking, updatedAt: new Date() };
  await db
    .insert(artistProfiles)
    .values({ artistId, ...values })
    .onConflictDoUpdate({ target: artistProfiles.artistId, set: values });
  log.info("profile.saved", { artistId });
}

/** Profile text to change; a field left out stays as it is. */
export type ProfileTextInput = { shortBio?: string; longBio?: string; genre?: string };

/** Profile text checked as the profile form checks it: the short bio, the long bio as typed, and the genre. */
export function profileTextFromInput(input: ProfileTextInput) {
  return checkFields({
    shortBio: () => {
      if (input.shortBio === undefined) return undefined;
      const shortBio = input.shortBio.trim();
      if (shortBio.length > 500) throw new WorkspaceError("short-bio-too-long", "shortBio");
      return shortBio;
    },
    longBio: () => {
      if (input.longBio === undefined) return undefined;
      if (input.longBio.length > 50_000) throw new WorkspaceError("body-too-long", "longBio");
      return richTextFromInput(input.longBio, "longBio");
    },
    genre: () => {
      if (input.genre === undefined) return undefined;
      const genre = input.genre.trim();
      if (genre.length > 100) throw new WorkspaceError("genre-too-long", "genre");
      return genre;
    },
  });
}

/**
 * Save only the profile's text (as when a person accepts what the AI site
 * creator proposed, #214), live on every Site at once. The rest of the
 * profile is kept.
 */
export async function saveArtistProfileText(db: Db, actor: Actor, artistId: string, input: ProfileTextInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const checked = profileTextFromInput(input);
  const values = Object.fromEntries(Object.entries(checked).filter(([, value]) => value !== undefined));
  await db
    .insert(artistProfiles)
    .values({ artistId, ...values, updatedAt: new Date() })
    .onConflictDoUpdate({ target: artistProfiles.artistId, set: { ...values, updatedAt: new Date() } });
  log.info("profile.saved", { artistId, fields: Object.keys(values).join(",") });
}
