import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  artists,
  releases,
  releaseType,
  STREAMING_SERVICES,
  type ReleaseDraft,
  type ReleaseLink,
  type ReleasePerson,
  type ReleaseTrack,
  type ReleaseType,
  type StreamingService,
} from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { richTextBlocksSchema } from "../components/rich-text";
import { blocksFromText } from "../components/rich-text-format";
import { loadArtistMedia, needsAltText } from "../media/media";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { isLink, isRealDate, linesOf, optionalLink } from "./fields";
import { slugFromInput } from "./slugs";

/**
 * Releases (CONTEXT.md: Release): an Artist's albums, EPs, singles and
 * other records, managed by Editors and owners and shown on every Site of
 * the Artist (ADR 0001). Changes go to a Draft first
 * (src/content/draft-engine.ts); visitors see a Release once it is
 * published, even before its release date, so it can be announced with a
 * pre-save link.
 */

export type ReleaseRow = typeof releases.$inferSelect;

export type ReleaseTrackInput = { title: string; length: string; lyrics: string };

export type ReleaseDraftInput = {
  title: string;
  slug: string;
  type: string;
  releaseDate: string;
  label: string;
  artwork: string;
  /** In running order, as the form's track rows were posted. Rows left wholly empty are dropped. */
  tracks: ReleaseTrackInput[];
  streamingLinks: Partial<Record<StreamingService, string>>;
  /** One per line: "Rough Trade shop | https://...". */
  buyLinks: string;
  smartLink: string;
  preSaveLink: string;
  /** Rich text as typed (src/components/rich-text-format.ts). */
  story: string;
  credits: string;
  /** One per line: "Feargal Sharkey | vocals". */
  personnel: string;
};

const MAX_TRACKS = 100;
const TRACK_LENGTH = /^(?:\d{1,2}:)?[0-5]?\d:[0-5]\d$/;

const engine = draftEngine<ReleaseRow, ReleaseDraft>({
  table: releases,
  kind: "release",
  notFound: "release-not-found",
  slugIndex: "releases_artist_slug_unique",
  liveDraft,
  // WCAG 1.1.1: artwork goes live only once described (or marked decorative) in the media library.
  async beforePublish(tx, artistId, draft) {
    if (!draft.artwork) return;
    const artwork = (await loadArtistMedia(tx, artistId, [draft.artwork])).get(draft.artwork);
    if (artwork && needsAltText(artwork)) throw new WorkspaceError("image-needs-alt");
  },
});

/** The Artist's Releases for the admin list, newest release date first. */
export async function listReleases(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const shownDate = sql`coalesce((${releases.draft}->>'releaseDate')::date, ${releases.releaseDate})`;
  const rows = await db
    .select()
    .from(releases)
    .where(eq(releases.artistId, artistId))
    .orderBy(desc(shownDate), desc(releases.id))
    .limit(1000);
  return rows.map((row) => {
    const shown = row.draft ?? row;
    return { id: row.id, title: shown.title, type: shown.type, releaseDate: shown.releaseDate, editStatus: releaseEditStatus(row) };
  });
}

export const releaseEditStatus: (row: Pick<ReleaseRow, "publishedAt" | "draft">) => EditStatus = editStatusOf;

/** Add a Release: a Draft only, until published. */
export async function createRelease(db: Db, actor: Actor, artistId: string, input: ReleaseDraftInput) {
  // Checked before reading the form, which looks up the Artist's media; the engine checks again.
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await releaseFieldsFromInput(db, artistId, input);
  return engine.create(db, actor, artistId, fields, { slugTyped: input.slug.trim() !== "" });
}

/** A Release as its editor sees it: the Draft if there is one, else the live Release. */
export const editableRelease = engine.editable;

/** Save the form to the Release's Draft. */
export async function saveReleaseDraft(db: Db, actor: Actor, artistId: string, releaseId: string, input: ReleaseDraftInput) {
  // As in createRelease: before the media lookup.
  await requireOnArtist(db, actor, artistId, "edit-content");
  await engine.save(db, actor, artistId, releaseId, await releaseFieldsFromInput(db, artistId, input));
}

/** Make the Release's Draft live on every Site of the Artist. Refused while its artwork has no alt text. */
export const publishRelease = engine.publish;
/** Take a Release off every Site, keeping it as a Draft. */
export const unpublishRelease = engine.unpublish;
/** Throw away a live Release's unpublished changes. */
export const discardReleaseDraft = engine.discard;
/** Delete a Release for good, from every Site. */
export const deleteRelease = engine.remove;

/** The Artist whose discography this is, for those who may manage it. */
export async function releasesArtist(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  if (!artist) throw new WorkspaceError("artist-not-found");
  return artist;
}

/** The form's values, checked. The URL name is made from the title when left empty. */
export async function releaseFieldsFromInput(db: Pick<Db, "select">, artistId: string, input: ReleaseDraftInput): Promise<ReleaseDraft> {
  const title = input.title.trim();
  if (!title) throw new WorkspaceError("name-missing", "title");
  if (title.length > 200) throw new WorkspaceError("name-too-long", "title");
  const type = input.type as ReleaseType;
  if (!(releaseType.enumValues as readonly string[]).includes(type)) throw new WorkspaceError("release-type-invalid", "type");
  const releaseDate = input.releaseDate.trim();
  if (!isRealDate(releaseDate)) throw new WorkspaceError("release-date-invalid", "releaseDate");
  const label = input.label.trim();
  if (label.length > 200) throw new WorkspaceError("name-too-long", "label");
  const artwork = input.artwork.trim() || null;
  if (artwork) {
    // Only the Artist's own images: anything else would never show on its Sites.
    const found = isUuid(artwork) ? (await loadArtistMedia(db, artistId, [artwork])).get(artwork) : undefined;
    if (!found || found.kind !== "image") throw new WorkspaceError("media-not-found", "artwork");
  }
  const story = richTextBlocksSchema.safeParse(blocksFromText(input.story));
  if (!story.success) throw new WorkspaceError("body-too-long", "story");
  const credits = input.credits.trim();
  if (credits.length > 5000) throw new WorkspaceError("credits-too-long", "credits");
  return {
    slug: slugFromInput(input.slug, title),
    title,
    type,
    releaseDate,
    label,
    artwork,
    tracks: tracksFromInput(input.tracks),
    streamingLinks: streamingLinksFromInput(input.streamingLinks),
    buyLinks: buyLinksFromText(input.buyLinks),
    smartLink: optionalLink(input.smartLink, "release-link-invalid", "smartLink"),
    preSaveLink: optionalLink(input.preSaveLink, "release-link-invalid", "preSaveLink"),
    story: story.data,
    credits,
    personnel: personnelFromText(input.personnel),
  };
}

function tracksFromInput(rows: ReleaseTrackInput[]): ReleaseTrack[] {
  const tracks = rows
    .map((row) => ({ title: row.title.trim(), length: row.length.trim(), lyrics: row.lyrics.replace(/\r\n?/g, "\n").trim() }))
    .filter((row) => row.title || row.length || row.lyrics);
  const invalid =
    tracks.length > MAX_TRACKS ||
    tracks.some((t) => !t.title || t.title.length > 200 || (t.length && !TRACK_LENGTH.test(t.length)) || t.lyrics.length > 20_000);
  if (invalid) throw new WorkspaceError("release-track-invalid", "tracks");
  return tracks.map((t) => ({ title: t.title, length: t.length || null, lyrics: t.lyrics }));
}

function streamingLinksFromInput(input: Partial<Record<StreamingService, string>>) {
  const links: Partial<Record<StreamingService, string>> = {};
  for (const service of STREAMING_SERVICES) {
    const link = optionalLink(input[service] ?? "", "release-link-invalid", `stream-${service}`);
    if (link) links[service] = link;
  }
  return links;
}

/** Lines of two parts split at the first "|", such as "Vinyl | https://..." or "Feargal Sharkey | vocals". */
function splitPairs(text: string, error: "release-buy-links-invalid" | "release-personnel-invalid", field: string, maxLines: number) {
  return linesOf(text, { maxLines, maxLength: 700 }, error, field).map((line) => {
    const split = line.indexOf("|");
    const [left, right] = split < 0 ? [line, ""] : [line.slice(0, split).trim(), line.slice(split + 1).trim()];
    if (!left || !right || left.length > 200 || right.length > 500) throw new WorkspaceError(error, field);
    return [left, right] as const;
  });
}

function buyLinksFromText(text: string): ReleaseLink[] {
  return splitPairs(text, "release-buy-links-invalid", "buyLinks", 10).map(([label, url]) => {
    if (!isLink(url)) throw new WorkspaceError("release-buy-links-invalid", "buyLinks");
    return { label, url };
  });
}

function personnelFromText(text: string): ReleasePerson[] {
  return splitPairs(text, "release-personnel-invalid", "personnel", 100).map(([name, role]) => {
    if (role.length > 200) throw new WorkspaceError("release-personnel-invalid", "personnel");
    return { name, role };
  });
}

function liveDraft(row: ReleaseRow): ReleaseDraft {
  return {
    slug: row.slug,
    title: row.title,
    type: row.type,
    releaseDate: row.releaseDate,
    label: row.label,
    artwork: row.artwork,
    tracks: row.tracks,
    streamingLinks: row.streamingLinks,
    buyLinks: row.buyLinks,
    smartLink: row.smartLink,
    preSaveLink: row.preSaveLink,
    story: row.story,
    credits: row.credits,
    personnel: row.personnel,
  };
}
