import { requirePublishable, SONG_RULES, needsAttention } from "./publish-rules";
import { and, eq, sql } from "drizzle-orm";
import type { ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere } from "./content-list";
import { searchWhere } from "../db/like";
import { checkFields, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import { songs, type SongDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { richTextFromInput } from "./rich-text-input";
import { withSlug } from "./slugs";

/**
 * Songs (CONTEXT.md: Song): an Artist's songs, each with its writers, notes
 * and lyrics, managed by Editors and owners and shown on every Site of the
 * Artist (ADR 0001). A Release's tracks link to the Song of the same title
 * (src/content/song-titles.ts). Changes go to a Draft first
 * (src/content/draft-engine.ts).
 */

export type SongRow = typeof songs.$inferSelect;

export type SongDraftInput = {
  title: string;
  slug: string;
  writers: string;
  /** Rich text as typed (src/components/rich-text-format.ts). */
  notes: string;
  lyrics: string;
};

const MAX_LYRICS = 20_000;

const engine = draftEngine<SongRow, SongDraft>({
  contentType: "song",
  table: songs,
  kind: "song",
  notFound: "song-not-found",
  slugIndex: "songs_artist_slug_unique",
  liveDraft,
  beforePublish: (tx, artistId, draft) => requirePublishable(tx, artistId, SONG_RULES, draft),
});

/** The Artist's Songs for the admin list, newest first unless sorted otherwise, as the filter bar asks. */
export async function listSongs(db: Db, actor: Actor, artistId: string, options: { page?: PageRequest; filter?: ListFilter } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { page, filter = {} } = options;
  const shownTitle = sql<string>`coalesce(${songs.draft}->>'title', ${songs.title})`;
  const shownWriters = sql`coalesce(${songs.draft}->>'writers', ${songs.writers})`;
  const hasLyrics = sql`coalesce(${songs.draft}->>'lyrics', ${songs.lyrics}) <> ''`;
  if (filter.status === "attention") await attention.refresh(db, artistId);
  const where = and(
    eq(songs.artistId, artistId),
    searchWhere(filter.q, shownTitle, shownWriters),
    contentStatusWhere(songs, "song", filter.status),
    filter.lyrics === "with" ? hasLyrics : filter.lyrics === "without" ? sql`not ${hasLyrics}` : undefined,
  );
  const order = contentOrder(filter.sort, { date: sql`${songs.createdAt}`, title: shownTitle, id: songs.id });
  return fetchPage(page, () => countRows(db, songs, where), async (limit, offset) => {
    const rows = await limited(
      db
        .select({ id: songs.id, title: shownTitle, writers: sql<string>`coalesce(${songs.draft}->>'writers', ${songs.writers})`, publishedAt: songs.publishedAt, draft: songs.draft })
        .from(songs)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    );
    return rows.map((row) => ({ id: row.id, title: row.title, writers: row.writers, editStatus: songEditStatus(row) }));
  });
}

export const songEditStatus: (row: Pick<SongRow, "publishedAt" | "draft">) => EditStatus = editStatusOf;

/** Add a Song: a Draft only, until published. */
export async function createSong(db: Db, actor: Actor, artistId: string, input: SongDraftInput) {
  return engine.create(db, actor, artistId, songFieldsFromInput(input), { slugTyped: input.slug.trim() !== "" });
}

/** A Song as its editor sees it: the Draft if there is one, else the live Song. */
export const editableSong = engine.editable;

/** Save the form to the Song's Draft. */
export async function saveSongDraft(db: Db, actor: Actor, artistId: string, songId: string, input: SongDraftInput) {
  return engine.save(db, actor, artistId, songId, songFieldsFromInput(input));
}

/** Make the Song's Draft live on every Site of the Artist. */
export const publishSong = engine.publish;
/** Take a Song off every Site, keeping it as a Draft. */
export const unpublishSong = engine.unpublish;
/** Throw away a live Song's unpublished changes. */
export const discardSongDraft = engine.discard;
/** Delete a Song for good, from every Site. Tracks of its title stay on their Releases, unlinked. */
export const deleteSong = engine.remove;

/** The Artist whose Songs these are, for those who may manage them. */
export const songsArtist = contentArtist;

/** The form's values, checked. The URL name is made from the title when left empty. */
export function songFieldsFromInput(input: SongDraftInput): SongDraft {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = checkFields({
    title: () => need(CHECKS.title(input.title), "title"),
    writers: () => need(CHECKS.optionalName(input.writers), "writers"),
    notes: () => richTextFromInput(input.notes, "notes"),
    lyrics: () => {
      const lyrics = input.lyrics.replace(/\r\n?/g, "\n").trim();
      if (lyrics.length > MAX_LYRICS) throw new WorkspaceError("lyrics-too-long", "lyrics");
      return lyrics;
    },
    slug: () => need(CHECKS.slug(input.slug), "slug"),
  });
  return withSlug(fields);
}

function liveDraft(row: SongRow): SongDraft {
  return { slug: row.slug, title: row.title, writers: row.writers, notes: row.notes, lyrics: row.lyrics };
}

/** Live songs that break the publish rules: shown as Needs attention (#121). */
const attention = needsAttention("song", songs, SONG_RULES, liveDraft);

/** Finds live items that need attention (#121): `among` (what each lacks, by id) and `refresh` (before the status filter). */
export const songsNeedingAttention = attention;
