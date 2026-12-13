import { requirePublishable, RELEASE_RULES, needsAttention } from "./publish-rules";
import { and, eq, sql } from "drizzle-orm";
import type { ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere, equalsWhere, yearWhere } from "./content-list";
import { searchWhere } from "../db/like";
import { checkFieldsAsync, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { RELEASE_MESSAGES } from "@/admin/forms/messages";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import {
  releases,
  releaseType,
  STREAMING_SERVICES,
  type ReleaseDraft,
  type ReleaseLink,
  type ReleasePerson,
  type ReleaseTrack,
  type ReleaseType,
  TRACK_AUDIO_PARTS,
  type TrackAudioPart,
  type StreamingService,
} from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { richTextFromInput } from "./rich-text-input";
import { WorkspaceError } from "../admin/workspace-error";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { artistImage } from "./artist-image";
import { linesOf } from "./fields";
import { loadArtistMedia } from "../media/media";
import { withSlug } from "./slugs";

/**
 * Releases (CONTEXT.md: Release): an Artist's albums, EPs, singles and
 * other records, managed by Editors and owners and shown on every Site of
 * the Artist (ADR 0001). Changes go to a Draft first
 * (src/content/draft-engine.ts); visitors see a Release once it is
 * published, even before its release date, so it can be announced with a
 * pre-save link.
 */

export type ReleaseRow = typeof releases.$inferSelect;

/** `audio` is a media id of the Artist's audio, or "" for none; `audioPart` is "full" or "clip" (whole track when anything else). */
export type ReleaseTrackInput = { title: string; length: string; lyrics: string; audio?: string; audioPart?: string };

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
export const TRACK_LENGTH = /^(?:\d{1,2}:)?[0-5]?\d:[0-5]\d$/;

const engine = draftEngine<ReleaseRow, ReleaseDraft>({
  contentType: "release",
  table: releases,
  kind: "release",
  notFound: "release-not-found",
  slugIndex: "releases_artist_slug_unique",
  liveDraft,
  // WCAG 1.1.1: artwork goes live only once described (or marked decorative) in the media library.
  beforePublish: (tx, artistId, draft) => requirePublishable(tx, artistId, RELEASE_RULES, draft),
});

/** The Artist's Releases for the admin list, newest release date first unless sorted otherwise, as the filter bar asks. */
export async function listReleases(db: Db, actor: Actor, artistId: string, options: { page?: PageRequest; filter?: ListFilter } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { page, filter = {} } = options;
  const shownDate = sql`coalesce((${releases.draft}->>'releaseDate')::date, ${releases.releaseDate})`;
  const shownTitle = sql`coalesce(${releases.draft}->>'title', ${releases.title})`;
  if (filter.status === "attention") await attention.refresh(db, artistId);
  const where = and(
    eq(releases.artistId, artistId),
    searchWhere(filter.q, shownTitle),
    contentStatusWhere(releases, "release", filter.status),
    equalsWhere(filter.type, sql`coalesce(${releases.draft}->>'type', ${releases.type}::text)`),
    yearWhere(filter.year, shownDate),
  );
  const order = contentOrder(filter.sort, { date: shownDate, title: shownTitle, id: releases.id });
  return fetchPage(page, () => countRows(db, releases, where), async (limit, offset) => {
    const rows = await limited(
      db
        .select()
        .from(releases)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    );
    return rows.map((row) => {
      const shown = row.draft ?? row;
      return { id: row.id, title: shown.title, type: shown.type, releaseDate: shown.releaseDate, editStatus: releaseEditStatus(row) };
    });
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

/** The media a Release's Draft uses: its artwork and its tracks' audio, for the form's media fields. */
export function releaseMediaIds(draft: Pick<ReleaseDraft, "artwork" | "tracks">) {
  return [draft.artwork, ...draft.tracks.map((track) => track.audio?.media)].filter((id): id is string => !!id);
}

/** The Artist whose discography this is, for those who may manage it. */
export const releasesArtist = contentArtist;

/** The form's values, checked. The URL name is made from the title when left empty. */
export async function releaseFieldsFromInput(db: Pick<Db, "select">, artistId: string, input: ReleaseDraftInput): Promise<ReleaseDraft> {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = await checkFieldsAsync({
    title: () => need(CHECKS.title(input.title), "title"),
    type: () => {
      const type = input.type as ReleaseType;
      if (!(releaseType.enumValues as readonly string[]).includes(type)) throw new WorkspaceError("release-type-invalid", "type");
      return type;
    },
    releaseDate: () => need(CHECKS.requiredDate(input.releaseDate), "releaseDate", RELEASE_MESSAGES),
    label: () => need(CHECKS.optionalName(input.label), "label"),
    artwork: () => artistImage(db, artistId, input.artwork, "artwork"),
    tracks: () => tracksFromInput(db, artistId, input.tracks),
    streamingLinks: () => streamingLinksFromInput(input.streamingLinks),
    buyLinks: () => buyLinksFromText(input.buyLinks),
    smartLink: () => need(CHECKS.link(input.smartLink), "smartLink", RELEASE_MESSAGES),
    preSaveLink: () => need(CHECKS.link(input.preSaveLink), "preSaveLink", RELEASE_MESSAGES),
    story: () => richTextFromInput(input.story, "story"),
    credits: () => {
      const credits = input.credits.trim();
      if (credits.length > 5000) throw new WorkspaceError("credits-too-long", "credits");
      return credits;
    },
    personnel: () => personnelFromText(input.personnel),
    slug: () => need(CHECKS.slug(input.slug), "slug"),
  });
  return withSlug(fields);
}

async function tracksFromInput(db: Pick<Db, "select">, artistId: string, rows: ReleaseTrackInput[]): Promise<ReleaseTrack[]> {
  const tracks = rows
    .map((row) => ({
      title: row.title.trim(),
      length: row.length.trim(),
      lyrics: row.lyrics.replace(/\r\n?/g, "\n").trim(),
      audio: (row.audio ?? "").trim().toLowerCase(),
      part: (TRACK_AUDIO_PARTS as readonly string[]).includes(row.audioPart ?? "") ? (row.audioPart as TrackAudioPart) : "full",
    }))
    .filter((row) => row.title || row.length || row.lyrics || row.audio);
  const invalid =
    tracks.length > MAX_TRACKS ||
    tracks.some((t) => !t.title || t.title.length > 200 || (t.length && !TRACK_LENGTH.test(t.length)) || t.lyrics.length > 20_000);
  if (invalid) throw new WorkspaceError("release-track-invalid", "tracks");
  // Only the Artist's own audio: anything else would never play on its Sites.
  const library = await loadArtistMedia(db, artistId, tracks.map((t) => t.audio).filter(Boolean));
  if (tracks.some((t) => t.audio && library.get(t.audio)?.kind !== "audio")) throw new WorkspaceError("release-track-audio-invalid", "tracks");
  return tracks.map((t) => ({ title: t.title, length: t.length || null, lyrics: t.lyrics, ...(t.audio ? { audio: { media: t.audio, part: t.part } } : {}) }));
}

function streamingLinksFromInput(input: Partial<Record<StreamingService, string>>) {
  const links: Partial<Record<StreamingService, string>> = {};
  for (const service of STREAMING_SERVICES) {
    const link = need(CHECKS.link(input[service] ?? ""), `stream-${service}`, RELEASE_MESSAGES);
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
    const link = CHECKS.link(url);
    if (!link.ok || !link.value) throw new WorkspaceError("release-buy-links-invalid", "buyLinks");
    return { label, url: link.value };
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

/** Live releases that break the publish rules: shown as Needs attention (#121). */
const attention = needsAttention("release", releases, RELEASE_RULES, liveDraft);

/** Finds live items that need attention (#121): `among` (what each lacks, by id) and `refresh` (before the status filter). */
export const releasesNeedingAttention = attention;
