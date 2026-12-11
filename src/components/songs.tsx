import { z } from "zod";
import { middayOf } from "../content/dates";
import { RELEASE_TYPE_LABELS } from "../content/release-names";
import { discography } from "../content/releases-public";
import { songKey } from "../content/song-titles";
import { liveSongs, type SiteSong, type SiteSongSummary } from "../content/songs-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ReleaseType } from "../db/schema";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { Pager, pageWindow, type PagedData } from "./paging";
import { RichTextBlocks } from "./rich-text";

/**
 * Song Components: the song list, A to Z, and the parts of the song Detail
 * layout (title and writers, notes, lyrics, and the Releases it is on).
 */

/** The Song a song Detail layout is showing, if any. */
function shownSong(context: ComponentContext) {
  return context.detail?.type === "song" ? context.detail.song : null;
}

const listSchema = z.object({ heading: z.string().trim().max(200), pageSize: z.number().int().min(1).max(200), showWriters: z.boolean() });
type ListProps = z.infer<typeof listSchema>;
type ListedSong = SiteSongSummary & { href: string | null };
type ListData = PagedData & { songs: ListedSong[]; basePath: string };

/** The song list: the Artist's Songs A to Z by title, a page at a time, each linking to its page, optionally with its writers. */
export function SongList({ heading, showWriters, data }: ListProps & { data: ListData }) {
  const { songs, paging } = data;
  return (
    <section className="c-song-list" aria-label={heading ? undefined : "Songs"}>
      {heading ? <h2 className="c-song-list__heading">{heading}</h2> : null}
      {songs.length === 0 ? (
        <p className="c-song-list__empty">No songs yet.</p>
      ) : (
        <ul className="c-song-list__items">
          {songs.map((song) => (
            <li key={song.id} className="c-song-list__item">
              <span className="c-song-list__title">{song.href ? <a href={song.href}>{song.title}</a> : song.title}</span>
              {showWriters && song.writers ? (
                <span className="c-song-list__writers">
                  <span className="bc-visually-hidden">, written by </span>
                  {song.writers}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Pager basePath={data.basePath} pageNumber={paging.pageNumber} pageCount={paging.pageCount} label={heading ? `${heading}: pages` : "Song pages"} />
    </section>
  );
}

export const songListComponent = defineComponent<ListProps, ListData>({
  type: "song-list",
  name: "Song list",
  description: "The Artist's Songs from A to Z, each linking to its page, a page at a time.",
  schema: listSchema,
  defaults: { heading: "Songs", pageSize: 200, showWriters: false },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Songs per page", kind: "number", hint: "From 1 to 200." },
    { name: "showWriters", label: "Show who wrote each song", kind: "checkbox" },
  ],
  async load({ pageSize }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const found = await liveSongs(context.db, context.artistId, { limit, offset });
    const pattern = context.detailPatterns.song;
    const { pageCount } = pageWindow(found.total, pageSize, context.pageNumber);
    return {
      songs: found.songs.map((song) => ({ ...song, href: pattern ? fillUrlPattern(pattern, { slug: song.slug }) : null })),
      basePath: context.basePath,
      paging: { pageNumber: context.pageNumber, pageCount },
    };
  },
  classNames: [
    { selector: ".c-song-list", description: "Song list: the whole list" },
    { selector: ".c-song-list__heading", description: "Song list: its heading" },
    { selector: ".c-song-list__items", description: "Song list: the list of Songs" },
    { selector: ".c-song-list__item", description: "Song list: one Song" },
    { selector: ".c-song-list__title", description: "Song list: its title, linking to the Song" },
    { selector: ".c-song-list__writers", description: "Song list: who wrote it" },
    { selector: ".c-song-list__empty", description: "Song list: shown when there are no Songs" },
  ],
  css: `.c-song-list {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-song-list__heading {
  margin-block-end: var(--bc-space-3);
}
.c-song-list__items {
  columns: 16rem auto;
  column-gap: var(--bc-space-4);
  padding: 0;
  list-style: none;
}
.c-song-list__item {
  break-inside: avoid;
  padding-block: var(--bc-space-1);
}
.c-song-list__item a {
  display: inline-block;
  min-height: 1.5rem;
}
.c-song-list__writers {
  display: block;
  color: var(--bc-color-muted-text);
}`,
  render: SongList,
});

const headerSchema = z.object({ showWriters: z.boolean() });
type HeaderProps = z.infer<typeof headerSchema>;

/** The Song's title as the Page's main heading, with who wrote it. */
export function SongHeader({ showWriters, data }: HeaderProps & { data: SiteSong | null }) {
  if (!data) return null;
  return (
    <header className="c-song-header">
      <h1>{data.title}</h1>
      {showWriters && data.writers ? <p className="c-song-header__writers">{`Written by ${data.writers}`}</p> : null}
    </header>
  );
}

export const songHeaderComponent = defineComponent<HeaderProps, SiteSong | null>({
  type: "song-header",
  name: "Song: title and writers",
  description: "The Song's title and who wrote it.",
  detailOf: "song",
  schema: headerSchema,
  defaults: { showWriters: true },
  fields: [{ name: "showWriters", label: "Show who wrote it", kind: "checkbox" }],
  load: async (_, context) => shownSong(context),
  classNames: [
    { selector: ".c-song-header", description: "Song title and writers (Detail layout): the whole header" },
    { selector: ".c-song-header h1", description: "Song title and writers: the title" },
    { selector: ".c-song-header__writers", description: "Song title and writers: who wrote it" },
  ],
  css: `.c-song-header {
  max-width: 70ch;
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-song-header__writers {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}`,
  render: SongHeader,
});

const textSchema = z.object({ heading: z.string().trim().max(200) });
type TextProps = z.infer<typeof textSchema>;

/** Notes about the Song. Headings in them start below the Page's own. */
export function SongNotes({ heading, data }: TextProps & { data: SiteSong | null }) {
  if (!data || data.notes.length === 0) return null;
  const shift = heading ? 3 : 2;
  return (
    <section className="c-song-notes" aria-label={heading ? undefined : "About the song"}>
      {heading ? <h2>{heading}</h2> : null}
      <RichTextBlocks blocks={data.notes.map((b) => (b.type === "heading" && b.level < shift ? { ...b, level: shift as 2 | 3 } : b))} />
    </section>
  );
}

export const songNotesComponent = defineComponent<TextProps, SiteSong | null>({
  type: "song-notes",
  name: "Song: notes",
  description: "Notes about the Song, such as its story.",
  detailOf: "song",
  schema: textSchema,
  defaults: { heading: "" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional, such as About the song." }],
  load: async (_, context) => shownSong(context),
  classNames: [
    { selector: ".c-song-notes", description: "Song notes (Detail layout): the whole text" },
    { selector: ".c-song-notes h2", description: "Song notes: its heading, and headings in the text" },
  ],
  css: `.c-song-notes {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-song-notes > * + * {
  margin-block-start: var(--bc-space-2);
}`,
  render: SongNotes,
});

/** The Song's lyrics, lines kept. */
export function SongLyrics({ heading, data }: TextProps & { data: SiteSong | null }) {
  if (!data || !data.lyrics) return null;
  return (
    <section className="c-song-lyrics" aria-label={heading ? undefined : "Lyrics"}>
      {heading ? <h2>{heading}</h2> : null}
      {data.lyrics.split(/\n{2,}/).map((verse, i) => (
        <p key={i} className="c-song-lyrics__verse">
          {verse}
        </p>
      ))}
    </section>
  );
}

export const songLyricsComponent = defineComponent<TextProps, SiteSong | null>({
  type: "song-lyrics",
  name: "Song: lyrics",
  description: "The Song's lyrics, a paragraph to each verse.",
  detailOf: "song",
  schema: textSchema,
  defaults: { heading: "Lyrics" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }],
  load: async (_, context) => shownSong(context),
  classNames: [
    { selector: ".c-song-lyrics", description: "Song lyrics (Detail layout): the whole block" },
    { selector: ".c-song-lyrics h2", description: "Song lyrics: its heading" },
    { selector: ".c-song-lyrics__verse", description: "Song lyrics: one verse (lines kept)" },
  ],
  css: `.c-song-lyrics {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-song-lyrics h2 {
  margin-block-end: var(--bc-space-2);
}
.c-song-lyrics__verse {
  white-space: pre-line;
}
.c-song-lyrics__verse + .c-song-lyrics__verse {
  margin-block-start: var(--bc-space-2);
}`,
  render: SongLyrics,
});

/** A Release a Song is on, as the Song's page lists it. */
type SongRelease = { id: string; title: string; type: ReleaseType; year: string; href: string | null };

/** The published Releases with a track of this Song (src/content/song-titles.ts), oldest first, at most 500. */
async function releasesWithSong(context: ComponentContext, song: SiteSong): Promise<SongRelease[]> {
  const key = songKey(song.title);
  const pattern = context.detailPatterns.release;
  const all = await discography(context.db, context.artistId);
  return all
    .filter((release) => release.tracks.some((track) => songKey(track.title) === key))
    .reverse()
    .map((release) => ({
      id: release.id,
      title: release.title,
      type: release.type,
      year: release.releaseDate.slice(0, 4),
      href: pattern ? fillUrlPattern(pattern, { slug: release.slug, date: middayOf(release.releaseDate) }) : null,
    }));
}

/** The Releases the Song is on, oldest first, each linking to its page. */
export function SongReleases({ heading, data }: TextProps & { data: SongRelease[] }) {
  if (data.length === 0) return null;
  return (
    <section className="c-song-releases" aria-label={heading ? undefined : "Appears on"}>
      {heading ? <h2>{heading}</h2> : null}
      <ul className="c-song-releases__items">
        {data.map((release) => (
          <li key={release.id} className="c-song-releases__item">
            {release.href ? <a href={release.href}>{release.title}</a> : release.title}
            <span className="c-song-releases__meta">{` (${RELEASE_TYPE_LABELS[release.type]}, ${release.year})`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const songReleasesComponent = defineComponent<TextProps, SongRelease[]>({
  type: "song-releases",
  name: "Song: releases it is on",
  description: "The Releases with a track of this Song, oldest first, each linking to its page.",
  detailOf: "song",
  schema: textSchema,
  defaults: { heading: "Appears on" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }],
  async load(_, context) {
    const song = shownSong(context);
    return song ? releasesWithSong(context, song) : [];
  },
  classNames: [
    { selector: ".c-song-releases", description: "Song releases (Detail layout): the whole block" },
    { selector: ".c-song-releases h2", description: "Song releases: its heading" },
    { selector: ".c-song-releases__items", description: "Song releases: the list of Releases" },
    { selector: ".c-song-releases__item", description: "Song releases: one Release, linking to its page" },
    { selector: ".c-song-releases__meta", description: "Song releases: a Release's kind and year" },
  ],
  css: `.c-song-releases {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-song-releases__items {
  padding: 0;
  list-style: none;
}
.c-song-releases__item {
  padding-block: var(--bc-space-1);
}
.c-song-releases__meta {
  color: var(--bc-color-muted-text);
}`,
  render: SongReleases,
});
