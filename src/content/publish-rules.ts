import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { media, mediaItemTags, type GigDraft, type NewsPostDraft, type PhotoGalleryDraft, type ReleaseDraft, type SongDraft, type VideoGalleryDraft } from "../db/schema";
import { FormProblems, type FormProblem } from "../admin/forms/problems";
import { isUuid } from "../admin/uuid";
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

type MediaFacts = { kind: string; needsAlt: boolean; untagged: boolean };

const missing = (field: string, code: FormProblem["code"]): FormProblem => ({ field, code });
const blocksIn = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export const NEWS_RULES: PublishRules<NewsPostDraft> = {
  check: (d) => [...(blocksIn(d.body) === 0 ? [missing("body", "news-body-missing")] : []), ...(!d.coverImage ? [missing("coverImage", "news-cover-missing")] : [])],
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
  check: (d) => [...(!d.artwork ? [missing("artwork", "release-artwork-missing")] : []), ...(d.tracks.length === 0 ? [missing("tracks", "release-tracks-missing")] : [])],
  media: (d) => [
    { field: "artwork", ids: d.artwork ? [d.artwork] : [] },
    { field: "story", ids: imageIdsIn(d.story) },
  ],
};

export const PHOTO_GALLERY_RULES: PublishRules<PhotoGalleryDraft> = {
  check: (d) => (d.photos.length === 0 ? [missing("photos", "gallery-photos-missing")] : []),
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
  check: () => [],
  media: (d) => [{ field: "notes", ids: imageIdsIn(d.notes) }],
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
      { kind: row.kind, needsAlt: row.kind === "image" && !row.altText && !row.decorative, untagged: (row.kind === "image" || row.kind === "video") && !row.tagged },
    ]),
  );
}

function mediaProblems(fields: { field: string; ids: string[] }[], facts: Map<string, MediaFacts>): FormProblem[] {
  return fields.flatMap(({ field, ids }) => {
    const found = ids.map((id) => facts.get(id)).filter((f): f is MediaFacts => !!f);
    return [...(found.some((f) => f.needsAlt) ? [missing(field, "image-needs-alt")] : []), ...(found.some((f) => f.untagged) ? [missing(field, "media-needs-tag")] : [])];
  });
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
export function needsAttention<Row extends { id: string; publishedAt: Date | null }, Draft>(table: LiveTable, rules: PublishRules<Draft>, liveDraft: (row: Row) => Draft) {
  /** What each of these rows that is live lacks, by id. */
  const of = (db: Pick<Db, "select">, artistId: string, rows: Row[]) =>
    publishProblemsOf(
      db,
      artistId,
      rules,
      rows.filter((row) => row.publishedAt).map((row) => ({ id: row.id, draft: liveDraft(row) })),
    );
  return {
    /** What each live item of the Artist (of `among` when given, such as one page of a list) lacks, by id; items lacking nothing are left out. */
    async among(db: Pick<Db, "select">, artistId: string, among?: string[]) {
      if (among && among.length === 0) return new Map<string, FormProblem[]>();
      const rows = (await db
        .select()
        .from(table)
        .where(and(eq(table.artistId, artistId), isNotNull(table.publishedAt), among ? inArray(table.id, among) : undefined))) as unknown as Row[];
      return of(db, artistId, rows);
    },
    /** The ids of every live item of the Artist that needs attention, for the list's status filter. */
    async ids(db: Pick<Db, "select">, artistId: string) {
      return [...(await this.among(db, artistId)).keys()];
    },
  };
}
