import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { refreshAttention, type AttentionKind, type PublishedProblems } from "./attention-flags";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { media, mediaItemTags, type GigDraft, type NewsPostDraft, type PhotoGalleryDraft, type ReleaseDraft, type SongDraft, type VideoGalleryDraft } from "../db/schema";
import { FormProblems, type FormProblem } from "../admin/forms/problems";
import { isUuid } from "../admin/uuid";
import { CHECKS, type CheckResult } from "../admin/forms/rules";
import { imageIdsIn } from "../components/rich-text";

/**
 * What a Content item needs before it can be published (#121). Draft saves need only a title and the
 * always-true rules; publishing needs these too. Live items that break them (moved across from an old
 * site, or published before the rules) stay live, and show "Needs attention" with the same problems.
 */
export type PublishRules<Draft> = {
  /** Problems with the item's own fields. */
  check: (draft: Draft) => FormProblem[];
  /** The media the item shows, by the field that holds it: each image needs alt text (or decorative), and every photo and video a tag. */
  media: (draft: Draft) => { field: string; ids: string[] }[];
};

type MediaFacts = { needsAlt: boolean; untagged: boolean };

const missing = (field: string, code: FormProblem["code"]): FormProblem => ({ field, code });
/** A rule's problem with `field`, if it has one. */
export const problemOf = (field: string, result: CheckResult<unknown>): FormProblem[] => (result.ok ? [] : [{ field, code: result.code }]);

/** A title within its limit: forms check it on every save, but items moved across from an old site may break it. */
const titled = (d: { title: string }) => problemOf("title", CHECKS.title(d.title));
const blocksIn = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export const NEWS_RULES: PublishRules<NewsPostDraft> = {
  check: (d) => [...titled(d), ...(blocksIn(d.body) === 0 ? [missing("body", "news-body-missing")] : []), ...(!d.coverImage ? [missing("coverImage", "news-cover-missing")] : [])],
  media: (d) => [
    { field: "coverImage", ids: d.coverImage ? [d.coverImage] : [] },
    { field: "body", ids: imageIdsIn(d.body) },
  ],
};

export const GIG_RULES: PublishRules<GigDraft> = {
  check: (d) => [
    ...(!d.date ? [missing("date", "gig-date-invalid")] : []),
    ...(!d.venue.trim() ? [missing("venue", "gig-venue-missing")] : []),
    ...(!d.city.trim() ? [missing("city", "gig-city-missing")] : []),
    ...(!d.country.trim() ? [missing("country", "gig-country-missing")] : []),
    ...(d.status === "on-sale" && !d.ticketUrl ? [missing("ticketUrl", "gig-ticket-link-missing")] : []),
  ],
  media: () => [],
};

export const RELEASE_RULES: PublishRules<ReleaseDraft> = {
  check: (d) => [...titled(d), ...(!d.artwork ? [missing("artwork", "release-artwork-missing")] : []), ...(d.tracks.length === 0 ? [missing("tracks", "release-tracks-missing")] : [])],
  media: (d) => [
    { field: "artwork", ids: d.artwork ? [d.artwork] : [] },
    { field: "story", ids: imageIdsIn(d.story) },
  ],
};

export const PHOTO_GALLERY_RULES: PublishRules<PhotoGalleryDraft> = {
  check: (d) => [...titled(d), ...(d.photos.length === 0 ? [missing("photos", "gallery-photos-missing")] : [])],
  media: (d) => [
    { field: "cover", ids: d.cover ? [d.cover] : [] },
    { field: "photos", ids: d.photos.map((p) => p.media) },
  ],
};

export const VIDEO_GALLERY_RULES: PublishRules<VideoGalleryDraft> = {
  check: (d) => {
    // WCAG 1.2.2: uploaded videos go live only with captions. YouTube and Vimeo carry their own.
    const uncaptioned = d.videos.findIndex((v) => v.source === "upload" && !v.captions);
    return [
      ...titled(d),
      ...(d.videos.length === 0 ? [missing("videos", "gallery-videos-missing")] : []),
      ...(uncaptioned >= 0 ? [{ field: "videos", code: "video-needs-captions" as const, detail: String(uncaptioned + 1) }] : []),
    ];
  },
  media: (d) => [
    { field: "cover", ids: d.cover ? [d.cover] : [] },
    { field: "videos", ids: d.videos.filter((v) => v.source === "upload").map((v) => v.ref) },
  ],
};

export const SONG_RULES: PublishRules<SongDraft> = {
  check: titled,
  media: (d) => [{ field: "notes", ids: imageIdsIn(d.notes) }],
};

/** A Line-up member: shown on Sites as soon as saved, so these apply to every save. */
export const LINEUP_RULES: PublishRules<{ role: string; photo: string | null }> = {
  check: (d) => [...(!d.role.trim() ? [missing("role", "member-role-missing")] : []), ...(!d.photo ? [missing("photo", "member-photo-missing")] : [])],
  media: (d) => [{ field: "photo", ids: d.photo ? [d.photo] : [] }],
};

/** Whether each media item needs alt text, and whether it (a photo or video) has no tag. */
async function mediaFacts(db: Pick<Db, "select">, artistId: string, ids: string[]): Promise<Map<string, MediaFacts>> {
  const wanted = [...new Set(ids.filter(isUuid))];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({
      id: media.id,
      kind: media.kind,
      altText: media.altText,
      decorative: media.decorative,
      tagged: sql<boolean>`exists (select 1 from ${mediaItemTags} where ${mediaItemTags.mediaId} = ${media.id})`,
    })
    .from(media)
    .where(and(eq(media.artistId, artistId), inArray(media.id, wanted)));
  return new Map(
    rows.map((row) => [
      row.id,
      { needsAlt: row.kind === "image" && !row.altText && !row.decorative, untagged: (row.kind === "image" || row.kind === "video") && !row.tagged },
    ]),
  );
}

function mediaProblems(fields: { field: string; ids: string[] }[], facts: Map<string, MediaFacts>): FormProblem[] {
  return fields.flatMap(({ field, ids }) => {
    const found = ids.map((id) => facts.get(id));
    return [
      // Chosen once, but deleted from the library (or never the Artist's) since.
      ...(found.some((f) => !f) ? [missing(field, "media-not-found")] : []),
      ...(found.some((f) => f?.needsAlt) ? [missing(field, "image-needs-alt")] : []),
      ...(found.some((f) => f?.untagged) ? [missing(field, "media-needs-tag")] : []),
    ];
  });
}

/** What the media in each field lacks: alt text, a tag, or being in the library at all. For forms that are live on save, such as the Artist profile. */
export async function mediaProblemsOf(db: Pick<Db, "select">, artistId: string, fields: { field: string; ids: string[] }[]) {
  return mediaProblems(fields, await mediaFacts(db, artistId, fields.flatMap((f) => f.ids)));
}

/** Everything each item lacks to be published, by item id; items lacking nothing are left out. One media lookup for them all. */
export async function publishProblemsOf<Draft>(db: Pick<Db, "select">, artistId: string, rules: PublishRules<Draft>, items: { id: string; draft: Draft }[]) {
  const facts = await mediaFacts(db, artistId, items.flatMap(({ draft }) => rules.media(draft).flatMap((m) => m.ids)));
  const found = new Map<string, FormProblem[]>();
  for (const { id, draft } of items) {
    const problems = [...rules.check(draft), ...mediaProblems(rules.media(draft), facts)];
    if (problems.length > 0) found.set(id, problems);
  }
  return found;
}

/** Refuse to publish with every problem the Draft has, for the form's error summary. */
export async function requirePublishable<Draft>(db: Pick<Db, "select">, artistId: string, rules: PublishRules<Draft>, draft: Draft) {
  const problems = (await publishProblemsOf(db, artistId, rules, [{ id: "", draft }])).get("");
  if (problems) throw new FormProblems(problems);
}

type LiveTable = PgTable & { id: PgColumn; artistId: PgColumn; publishedAt: PgColumn };

/**
 * "Needs attention" for one Content type: live items whose live values (not their Drafts) break the
 * publish rules. They stay live; the rules apply the next time they are published.
 */
export function needsAttention<Row extends { id: string; publishedAt: Date | null }, Draft>(
  kind: AttentionKind,
  table: LiveTable,
  rules: PublishRules<Draft>,
  liveDraft: (row: Row) => Draft,
) {
  /** What each of these rows that is live lacks, by id. */
  // Live means shown now: a News post scheduled for later isn't yet.
  const of = (db: Pick<Db, "select">, artistId: string, rows: Row[], now = new Date()) =>
    publishProblemsOf(
      db,
      artistId,
      rules,
      rows.filter((row) => row.publishedAt && row.publishedAt <= now).map((row) => ({ id: row.id, draft: liveDraft(row) })),
    );
  /** What each live item of the Artist (of `ids` when given, such as one page of a list) lacks, by id; items lacking nothing are left out. */
  async function among(db: Pick<Db, "select">, artistId: string, ids?: string[]) {
    if (ids && ids.length === 0) return new Map<string, FormProblem[]>();
    const now = new Date();
    const rows = (await db
      .select()
      .from(table)
      .where(and(eq(table.artistId, artistId), lte(table.publishedAt, now), ids ? inArray(table.id, ids) : undefined))) as unknown as Row[];
    return of(db, artistId, rows, now);
  }
  /** What each published item lacks, scheduled ones too: the stored answer (#155), which the list joins with "live now". */
  const published: PublishedProblems = async (db, artistId, ids) => {
    const rows = (await db
      .select()
      .from(table)
      .where(and(eq(table.artistId, artistId), isNotNull(table.publishedAt), ids ? inArray(table.id, ids) : undefined))) as unknown as Row[];
    return publishProblemsOf(db, artistId, rules, rows.map((row) => ({ id: row.id, draft: liveDraft(row) })));
  };
  return {
    among,
    /** Bring the stored answers up to date, before a list filters by Needs attention (`flaggedWhere`). */
    refresh: (db: Db, artistId: string) => refreshAttention(db, kind, artistId, published),
  };
}
