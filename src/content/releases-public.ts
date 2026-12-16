import { and, asc, desc, eq, gt, inArray, isNotNull, lte } from "drizzle-orm";
import type { RichTextBlock } from "../components/rich-text";
import type { Db } from "../db/client";
import { EXAMPLE_ITEM_ID, SAMPLE_PARAGRAPHS, samplePictureId } from "./example-item";
import { releases, type ReleaseLink, type ReleasePerson, type ReleaseTrack, type ReleaseType, type StreamingService } from "../db/schema";

/**
 * Releases as Sites show them: published Releases of the Site's own Artist,
 * including ones not out yet (shown with their date and pre-save link).
 * "Out" means a release date on or before today, by the UK date
 * (`today` is a day such as "2026-12-10", from isoSiteDate in src/content/dates.ts).
 */

export type SiteRelease = {
  id: string;
  slug: string;
  title: string;
  type: ReleaseType;
  releaseDate: string;
  label: string;
  artwork: string | null;
  tracks: ReleaseTrack[];
  streamingLinks: Partial<Record<StreamingService, string>>;
  buyLinks: ReleaseLink[];
  smartLink: string | null;
  preSaveLink: string | null;
  story: RichTextBlock[];
  credits: string;
  personnel: ReleasePerson[];
};

type Reader = Pick<Db, "select">;

const columns = {
  id: releases.id,
  slug: releases.slug,
  title: releases.title,
  type: releases.type,
  releaseDate: releases.releaseDate,
  label: releases.label,
  artwork: releases.artwork,
  tracks: releases.tracks,
  streamingLinks: releases.streamingLinks,
  buyLinks: releases.buyLinks,
  smartLink: releases.smartLink,
  preSaveLink: releases.preSaveLink,
  story: releases.story,
  credits: releases.credits,
  personnel: releases.personnel,
};

const live = (artistId: string) => and(eq(releases.artistId, artistId), isNotNull(releases.publishedAt));

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const liveReleasesWhere = live;

function asSiteRelease(row: { [K in keyof typeof columns]: unknown }): SiteRelease {
  return row as SiteRelease;
}

/** The discography: published Releases, newest release date first, optionally of one type. At most 500. */
export async function discography(db: Reader, artistId: string, options: { type?: ReleaseType } = {}): Promise<SiteRelease[]> {
  const rows = await db
    .select(columns)
    .from(releases)
    .where(and(live(artistId), options.type ? eq(releases.type, options.type) : undefined))
    .orderBy(desc(releases.releaseDate), desc(releases.id))
    .limit(500);
  return rows.map(asSiteRelease);
}

/** The newest Release that is out by `today`, if any. */
export async function latestRelease(db: Reader, artistId: string, today: string): Promise<SiteRelease | null> {
  const [row] = await db
    .select(columns)
    .from(releases)
    .where(and(live(artistId), lte(releases.releaseDate, today)))
    .orderBy(desc(releases.releaseDate), desc(releases.id))
    .limit(1);
  return row ? asSiteRelease(row) : null;
}

/** The soonest published Release still to come out after `today`, if any. */
export async function nextRelease(db: Reader, artistId: string, today: string): Promise<SiteRelease | null> {
  const [row] = await db
    .select(columns)
    .from(releases)
    .where(and(live(artistId), gt(releases.releaseDate, today)))
    .orderBy(asc(releases.releaseDate), asc(releases.id))
    .limit(1);
  return row ? asSiteRelease(row) : null;
}

/** The Artist's published Release with this URL name, if any. */
export async function liveRelease(db: Reader, artistId: string, slug: string): Promise<SiteRelease | null> {
  const [row] = await db.select(columns).from(releases).where(and(live(artistId), eq(releases.slug, slug)));
  return row ? asSiteRelease(row) : null;
}

/** The Artist's published Releases with these URL names, by URL name. */
export async function liveReleasesBySlug(db: Reader, artistId: string, slugs: readonly string[]): Promise<Map<string, SiteRelease>> {
  const wanted = [...new Set(slugs)];
  const rows = wanted.length ? await db.select(columns).from(releases).where(and(live(artistId), inArray(releases.slug, wanted))) : [];
  return new Map(rows.map((row) => [row.slug, asSiteRelease(row)]));
}

/** The Artist's published Release with this id, if any. */
export async function liveReleaseById(db: Reader, artistId: string, id: string): Promise<SiteRelease | null> {
  const [row] = await db.select(columns).from(releases).where(and(live(artistId), eq(releases.id, id)));
  return row ? asSiteRelease(row) : null;
}

/** A Release to fill a release Detail layout's preview: the latest one out, else the next, else a made-up example. Never an unpublished Release. */
export async function sampleRelease(db: Reader, artistId: string, today: string): Promise<SiteRelease> {
  return (await latestRelease(db, artistId, today)) ?? (await nextRelease(db, artistId, today)) ?? EXAMPLE_RELEASE(today);
}

/** The made-up Release previews show while the Artist has none live (Sample content, CONTEXT.md). */
export const EXAMPLE_RELEASE = (today: string): SiteRelease => ({
  id: EXAMPLE_ITEM_ID,
  slug: "example-release",
  title: "Example Release",
  type: "album",
  releaseDate: today,
  label: "Example Records",
  artwork: samplePictureId(1),
  tracks: [
    { title: "First song", length: "3:05", lyrics: "Once a Release is published,\nthe preview shows the latest one here." },
    { title: "Second song", length: "2:41", lyrics: "" },
  ],
  streamingLinks: { spotify: "https://open.spotify.com/", "apple-music": "https://music.apple.com/", bandcamp: "https://bandcamp.com/" },
  buyLinks: [{ label: "Sample shop", url: "https://example.com/" }],
  smartLink: null,
  preSaveLink: null,
  story: [{ type: "paragraph", text: "This is how a Release's story will look on this Site." }, ...SAMPLE_PARAGRAPHS.map((text) => ({ type: "paragraph" as const, text }))],
  credits: "Produced by an example producer.",
  personnel: [{ name: "Example Player", role: "guitar" }],
});

/** The item as its Draft would show it, for a private preview of that item (#255): the live one with the Draft's changes. Null if the Artist has no such item. */
export async function draftRelease(db: Reader, artistId: string, id: string): Promise<SiteRelease | null> {
  const [row] = await db.select({ ...columns, draft: releases.draft }).from(releases).where(and(eq(releases.artistId, artistId), eq(releases.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return { ...live, ...draft } as SiteRelease;
}
