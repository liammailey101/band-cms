import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { RichTextBlock } from "../components/rich-text";
import type { Db } from "../db/client";
import { songs } from "../db/schema";
import { discography, type SiteRelease } from "./releases-public";
import { songKey } from "./song-titles";
import { EXAMPLE_ITEM_ID } from "./example-item";

/** Songs as Sites show them: published Songs of the Site's own Artist (ADR 0001), by title. */

export type SiteSong = {
  id: string;
  slug: string;
  title: string;
  writers: string;
  notes: RichTextBlock[];
  lyrics: string;
};

/** A Song in a list: without its notes and lyrics, which a list never shows, but whether it has lyrics. */
export type SiteSongSummary = Pick<SiteSong, "id" | "slug" | "title" | "writers"> & { hasLyrics: boolean };

type Reader = Pick<Db, "select">;

const columns = { id: songs.id, slug: songs.slug, title: songs.title, writers: songs.writers, notes: songs.notes, lyrics: songs.lyrics };
const summary = { id: songs.id, slug: songs.slug, title: songs.title, writers: songs.writers, hasLyrics: sql<boolean>`${songs.lyrics} <> ''` };

const live = (artistId: string) => and(eq(songs.artistId, artistId), isNotNull(songs.publishedAt));

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const liveSongsWhere = live;
const titleOrder = [asc(sql`lower(${songs.title})`), asc(songs.id)];

/** One page of the Artist's published Songs, A to Z by title; and how many there are. */
export async function liveSongs(db: Reader, artistId: string, query: { limit: number; offset: number }) {
  const where = live(artistId);
  const [rows, [{ total }]] = await Promise.all([
    db.select(summary).from(songs).where(where).orderBy(...titleOrder).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(songs).where(where),
  ]);
  return { songs: rows as SiteSongSummary[], total };
}

/** The lyrics of these published Songs of the Artist, by id. */
export async function liveSongLyrics(db: Reader, artistId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: songs.id, lyrics: songs.lyrics }).from(songs).where(and(live(artistId), inArray(songs.id, [...ids])));
  return new Map(rows.map((row) => [row.id, row.lyrics]));
}

/** The Artist's published Song with this URL name, if any. */
export async function liveSong(db: Reader, artistId: string, slug: string): Promise<SiteSong | null> {
  const [row] = await db.select(columns).from(songs).where(and(live(artistId), eq(songs.slug, slug)));
  return (row as SiteSong | undefined) ?? null;
}

/** The Artist's published Songs by title key (src/content/song-titles.ts); where two share a key, the first by URL name. */
async function liveSongsByKey(db: Reader, artistId: string): Promise<Map<string, SiteSongSummary>> {
  const rows = await db.select(summary).from(songs).where(live(artistId)).orderBy(asc(songs.slug));
  const byKey = new Map<string, SiteSongSummary>();
  for (const row of rows) {
    const key = songKey(row.title);
    if (key && !byKey.has(key)) byKey.set(key, row);
  }
  return byKey;
}

/**
 * The published Songs that tracks of these titles are, by each title as
 * given. A title no Song matches is left out; where two Songs share a title,
 * the first by URL name wins.
 */
export async function songsForTitles(db: Reader, artistId: string, titles: readonly string[]): Promise<Map<string, SiteSongSummary>> {
  const found = new Map<string, SiteSongSummary>();
  if (titles.length === 0) return found;
  const byKey = await liveSongsByKey(db, artistId);
  for (const title of titles) {
    const key = songKey(title);
    const song = key ? byKey.get(key) : undefined;
    if (song) found.set(title, song);
  }
  return found;
}

/**
 * The published Releases with a track of this Song, oldest first (at most
 * 500): the other way round from `songsForTitles`, so a Song lists exactly
 * the Releases whose tracks link to it. A Song that loses its title to
 * another (see `songsForTitles`) is on none.
 */
export async function releasesWithSong(db: Reader, artistId: string, song: Pick<SiteSong, "id" | "title">): Promise<SiteRelease[]> {
  const key = songKey(song.title);
  if (!key) return [];
  // Previews show a made-up example Song, which is on no Release.
  if ((await liveSongsByKey(db, artistId)).get(key)?.id !== song.id) return [];
  const all = await discography(db, artistId);
  return all.filter((release) => release.tracks.some((track) => songKey(track.title) === key)).reverse();
}

/** A Song to fill a song Detail layout's preview: the first published one by title, else a made-up example. Never an unpublished Song. */
export async function sampleSong(db: Reader, artistId: string): Promise<SiteSong> {
  const [row] = await db.select(columns).from(songs).where(live(artistId)).orderBy(...titleOrder).limit(1);
  return (
    (row as SiteSong | undefined) ?? {
      id: EXAMPLE_ITEM_ID,
      slug: "example-song",
      title: "Example Song",
      writers: "An example writer",
      notes: [{ type: "paragraph", text: "Once a Song is published, the preview shows it here." }],
      lyrics: "First line of the lyrics\nSecond line",
    }
  );
}

/** The item as its Draft would show it, for a private preview of that item (#255): the live one with the Draft's changes. Null if the Artist has no such item. */
export async function draftSong(db: Reader, artistId: string, id: string): Promise<SiteSong | null> {
  const [row] = await db.select({ ...columns, draft: songs.draft }).from(songs).where(and(eq(songs.artistId, artistId), eq(songs.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return { ...live, ...draft } as SiteSong;
}
