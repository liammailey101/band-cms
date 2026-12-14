import { z } from "zod";
import { middayOf } from "../content/dates";
import { RELEASE_TYPE_LABELS } from "../content/release-names";
import { liveSongLyrics, liveSongs, releasesWithSong, type SiteSong, type SiteSongSummary } from "../content/songs-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ReleaseType } from "../db/schema";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { Pager, pageWindow, type PagedData } from "./paging";
import { RichTextBlocks, underHeading } from "./rich-text";
import type { MediaLookup } from "./media";
import { SongLyricsDialog } from "./song-lyrics-dialog";
import { sampleSongs, showSamples } from "../content/sample-content";
import { isExampleItem } from "../content/example-item";

/**
 * Song Components: the song list, A to Z, and the parts of the song Detail
 * layout (title and writers, notes, lyrics, and the Releases it is on).
 */

/** A Song's address on this Site: its Song layout's, or null when the Site has none. */
export function songHref(context: Pick<ComponentContext, "detailPatterns">, slug: string) {
  const pattern = context.detailPatterns.song;
  return pattern ? fillUrlPattern(pattern, { slug }) : null;
}

/** The Song a song Detail layout is showing, if any. */
function shownSong(context: ComponentContext) {
  return context.detail?.type === "song" ? context.detail.song : null;
}

const listSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(1).max(200),
  showWriters: z.boolean(),
  layout: z.enum(["list", "letters"]).default("list"),
  intro: z.string().trim().max(300).default(""),
  emptyText: z.string().trim().max(200).default(""),
  linkSongs: z.enum(["always", "with-lyrics"]).default("always"),
  openLyrics: z.boolean().default(false),
});
type ListProps = z.infer<typeof listSchema>;
type ListedSong = SiteSongSummary & { href: string | null; lyrics: string | null };
type ListData = PagedData & { songs: ListedSong[]; total: number; basePath: string };

/** The letter a Song files under in the letters layout: its title's first letter, or # for a digit or anything else. ("The ..." files under T.) */
export function songLetter(title: string) {
  const first = title.trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

/** Songs in their order, in runs by letter: "#" (titles not starting with a letter) first, then A to Z, whatever the database's collation does with punctuation. */
function byLetter(songs: ListedSong[]) {
  const runs: { letter: string; songs: ListedSong[] }[] = [];
  for (const song of songs) {
    const letter = songLetter(song.title);
    const run = runs.find((r) => r.letter === letter);
    if (run) run.songs.push(song);
    else runs.push({ letter, songs: [song] });
  }
  return runs.sort((a, b) => (a.letter === b.letter ? 0 : a.letter === "#" ? -1 : b.letter === "#" ? 1 : a.letter < b.letter ? -1 : 1));
}

/** `dialogIndex`: the Song's place in the lyrics dialog's list, when its lyrics open over the page. */
function SongItem({ song, showWriters, dialogIndex }: { song: ListedSong; showWriters: boolean; dialogIndex: number | undefined }) {
  return (
    <li className="c-song-list__item">
      {dialogIndex !== undefined && song.href ? (
        <a className="c-song-list__lyrics-link" href={song.href} data-song={dialogIndex}>
          {song.title}
          <span className="c-song-list__mark" aria-hidden="true">
            {" ♫"}
          </span>
          <span className="bc-visually-hidden"> (lyrics)</span>
        </a>
      ) : song.href ? (
        <span className="c-song-list__title">
          <a href={song.href}>{song.title}</a>
        </span>
      ) : (
        <span className={`c-song-list__title${song.hasLyrics ? "" : " c-song-list__title--no-lyrics"}`}>{song.title}</span>
      )}
      {showWriters && song.writers ? (
        <span className="c-song-list__writers">
          <span className="bc-visually-hidden">, written by </span>
          {song.writers}
        </span>
      ) : null}
    </li>
  );
}

/**
 * The song list: the Artist's Songs A to Z by title, a page at a time, each
 * linking to its page (or, set to, only those with lyrics), optionally with
 * its writers; in one list or in runs by letter. Set to open lyrics, a Song
 * with lyrics opens them over the page.
 */
export function SongList({ heading, showWriters, layout, intro, emptyText, openLyrics, data }: ListProps & { data: ListData }) {
  const { songs, paging } = data;
  // Each Song with lyrics to open has its place in the dialog's list.
  const dialogSongs = openLyrics ? songs.flatMap((s) => (s.lyrics && s.href ? [{ id: s.id, title: s.title, writers: s.writers, lyrics: s.lyrics, href: s.href }] : [])) : [];
  const dialogIndex = new Map(dialogSongs.map((s, i) => [s.id, i]));
  const songItems = (some: ListedSong[]) => (
    <ul className="c-song-list__items">
      {some.map((song) => (
        <SongItem key={song.id} song={song} showWriters={showWriters} dialogIndex={dialogIndex.get(song.id)} />
      ))}
    </ul>
  );
  const LetterHeading = heading ? "h3" : "h2";
  const list =
    layout === "letters" ? (
      <div className="c-song-list__letters">
        {byLetter(songs).map((run) => (
          <div key={run.letter} className="c-song-list__group">
            <LetterHeading className="c-song-list__letter">{run.letter}</LetterHeading>
            {songItems(run.songs)}
          </div>
        ))}
      </div>
    ) : (
      songItems(songs)
    );
  return (
    <section className={`c-song-list c-song-list--${layout}`} aria-label={heading ? undefined : "Songs"}>
      {heading ? <h2 className="c-song-list__heading">{heading}</h2> : null}
      {songs.length > 0 && intro ? <p className="c-song-list__intro">{intro.replaceAll("{count}", String(data.total))}</p> : null}
      {songs.length === 0 ? (
        <p className="c-song-list__empty">{emptyText || "No songs yet."}</p>
      ) : dialogSongs.length > 0 ? (
        <SongLyricsDialog songs={dialogSongs}>{list}</SongLyricsDialog>
      ) : (
        list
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
  defaults: { heading: "Songs", pageSize: 200, showWriters: false, layout: "list", intro: "", emptyText: "", linkSongs: "always", openLyrics: false },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Songs per page", kind: "number", hint: "From 1 to 200." },
    { name: "showWriters", label: "Show who wrote each song", kind: "checkbox" },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "list", label: "One list" },
        { value: "letters", label: "By letter, A to Z" },
      ],
    },
    { name: "intro", label: "Words above the list", kind: "text", hint: "Optional. {count} is how many Songs there are." },
    { name: "emptyText", label: "Text when there are no Songs", kind: "text", hint: "Optional. Leave empty for \"No songs yet.\"" },
    {
      name: "linkSongs",
      label: "Link to each Song's page",
      kind: "select",
      options: [
        { value: "always", label: "Every Song" },
        { value: "with-lyrics", label: "Only Songs with lyrics" },
      ],
    },
    { name: "openLyrics", label: "Open lyrics over the page", kind: "checkbox", hint: "A Song with lyrics opens them, with a link to its page, and is marked ♫." },
  ],
  async load({ pageSize, linkSongs, openLyrics }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const live = await liveSongs(context.db, context.artistId, { limit, offset });
    const samples = (await showSamples(context, "song", live.total)) ? sampleSongs(pageSize) : null;
    const found = samples ? { songs: samples, total: samples.length } : live;
    const { pageCount } = pageWindow(found.total, pageSize, context.pageNumber);
    const lyrics = openLyrics ? await liveSongLyrics(context.db, context.artistId, found.songs.filter((s) => s.hasLyrics).map((s) => s.id)) : new Map<string, string>();
    return {
      songs: found.songs.map((song) => ({
        ...song,
        href: linkSongs === "always" || song.hasLyrics ? songHref(context, song.slug) : null,
        lyrics: lyrics.get(song.id) || null,
      })),
      total: found.total,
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
    { selector: ".c-song-list--list, .c-song-list--letters", description: "Song list: its layout setting" },
    { selector: ".c-song-list__intro", description: "Song list: the words above the list" },
    { selector: ".c-song-list__letters", description: "Song list: the runs by letter (letters layout)" },
    { selector: ".c-song-list__group", description: "Song list: one letter's Songs" },
    { selector: ".c-song-list__letter", description: "Song list: a letter's heading" },
    { selector: ".c-song-list__title--no-lyrics", description: "Song list: a Song without lyrics, not linked (set to link only Songs with lyrics)" },
    { selector: ".c-song-list__lyrics-link", description: "Song list: a Song whose lyrics open over the page (its page without JavaScript)" },
    { selector: ".c-song-list__mark", description: "Song list: the ♫ marking a Song with lyrics to open" },
    { selector: ".c-song-list__dialog", description: "Song list: the lyrics, open over the page" },
    { selector: ".c-song-list__dialog-panel", description: "Song list: the box holding the open lyrics" },
    { selector: ".c-song-list__dialog-head", description: "Song list: the open lyrics' title, writers and Close button" },
    { selector: ".c-song-list__dialog-title", description: "Song list: the open Song's title" },
    { selector: ".c-song-list__dialog-writers", description: "Song list: who wrote the open Song" },
    { selector: ".c-song-list__close", description: "Song list: the button closing the lyrics" },
    { selector: ".c-song-list__dialog-lyrics", description: "Song list: the open Song's lyrics, scrolling" },
    { selector: ".c-song-list__dialog-foot", description: "Song list: the link to the open Song's page" },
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
}
.c-song-list__intro {
  margin-block-end: var(--bc-space-3);
  color: var(--bc-color-muted-text);
}
.c-song-list__letters {
  columns: 16rem auto;
  column-gap: var(--bc-space-5);
}
.c-song-list__group {
  break-inside: avoid;
  margin-block-end: var(--bc-space-3);
}
.c-song-list--letters .c-song-list__items {
  columns: auto;
}
.c-song-list__title--no-lyrics, .c-song-list__mark {
  color: var(--bc-color-muted-text);
}
.c-song-list__lyrics-link {
  display: inline-block;
  min-height: 1.5rem;
}
.c-song-list__dialog {
  width: min(42rem, 100% - 2 * var(--bc-space-3));
  max-height: calc(100% - 2 * var(--bc-space-3));
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--bc-color-text) 20%, transparent);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
  color: var(--bc-color-text);
}
.c-song-list__dialog::backdrop {
  background: color-mix(in srgb, var(--bc-color-background) 85%, transparent);
}
.c-song-list__dialog-panel {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 4 * var(--bc-space-3));
}
.c-song-list__dialog-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--bc-space-2);
  padding: var(--bc-space-2) var(--bc-space-3);
  border-block-end: 1px solid color-mix(in srgb, var(--bc-color-text) 20%, transparent);
}
.c-song-list__dialog-title {
  margin: 0;
}
.c-song-list__dialog-writers {
  margin: 0;
  color: var(--bc-color-muted-text);
}
.c-song-list__close {
  min-width: 2.75rem;
  min-height: 2.75rem;
  border: 0;
  background: none;
  color: inherit;
  font-size: 1.5rem;
  cursor: pointer;
}
.c-song-list__dialog-lyrics {
  flex: 1;
  overflow-y: auto;
  padding: var(--bc-space-3);
  white-space: pre-line;
}
.c-song-list__dialog-foot {
  margin: 0;
  padding: var(--bc-space-2) var(--bc-space-3);
  border-block-start: 1px solid color-mix(in srgb, var(--bc-color-text) 20%, transparent);
  text-align: end;
}`,
  render: SongList,
});

const headerSchema = z.object({ showWriters: z.boolean(), writersFirst: z.boolean().default(false) });
type HeaderProps = z.infer<typeof headerSchema>;

/** The Song's title as the Page's main heading, with who wrote it (below the title, or above it). */
export function SongHeader({ showWriters, writersFirst, data }: HeaderProps & { data: SiteSong | null }) {
  if (!data) return null;
  const writers = showWriters && data.writers ? <p className="c-song-header__writers">{`Written by ${data.writers}`}</p> : null;
  return (
    <header className={`c-song-header${writersFirst ? " c-song-header--writers-first" : ""}`}>
      {writersFirst ? writers : null}
      <h1>{data.title}</h1>
      {writersFirst ? null : writers}
    </header>
  );
}

export const songHeaderComponent = defineComponent<HeaderProps, SiteSong | null>({
  type: "song-header",
  name: "Song: title and writers",
  description: "The Song's title and who wrote it.",
  detailOf: "song",
  schema: headerSchema,
  defaults: { showWriters: true, writersFirst: false },
  fields: [
    { name: "showWriters", label: "Show who wrote it", kind: "checkbox" },
    { name: "writersFirst", label: "Put who wrote it above the title", kind: "checkbox" },
  ],
  load: async (_, context) => shownSong(context),
  classNames: [
    { selector: ".c-song-header", description: "Song title and writers (Detail layout): the whole header" },
    { selector: ".c-song-header h1", description: "Song title and writers: the title" },
    { selector: ".c-song-header__writers", description: "Song title and writers: who wrote it" },
    { selector: ".c-song-header--writers-first", description: "Song title and writers: with who wrote it above the title" },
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
export function SongNotes({ heading, data, media }: TextProps & { data: SiteSong | null; media?: MediaLookup }) {
  if (!data || data.notes.length === 0) return null;
  return (
    <section className="c-song-notes" aria-label={heading ? undefined : "About the song"}>
      {heading ? <h2>{heading}</h2> : null}
      <RichTextBlocks blocks={underHeading(data.notes, !!heading)} media={media} />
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

/** Sample content: the Releases the made-up Song of a preview is on. */
const SAMPLE_SONG_RELEASES = (now: Date): SongRelease[] => [
  { id: "sample-1", title: "Sample release: lorem ipsum", type: "album", year: String(now.getUTCFullYear() - 1), href: null },
  { id: "sample-2", title: "Sample single: dolor sit amet", type: "single", year: String(now.getUTCFullYear()), href: null },
];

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
    if (!song) return [];
    // The made-up Song of a preview is on sample Releases.
    if (isExampleItem(song)) return SAMPLE_SONG_RELEASES(context.now);
    const pattern = context.detailPatterns.release;
    return (await releasesWithSong(context.db, context.artistId, song)).map((release) => ({
      id: release.id,
      title: release.title,
      type: release.type,
      year: release.releaseDate.slice(0, 4),
      href: pattern ? fillUrlPattern(pattern, { slug: release.slug, date: middayOf(release.releaseDate) }) : null,
    }));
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
