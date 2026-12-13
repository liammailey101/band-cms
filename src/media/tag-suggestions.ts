import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { lineupMembers, media, mediaItemTags, mediaTags, mediaTagSuggestions, newsPosts, photoGalleries, releases, videoGalleries } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { checkedAltText, needsAltText, readMediaFile, type MediaItem } from "./media";
import { setMediaTags } from "./media-tags";
import type { MediaStorage } from "./storage";
import { hasLetterOrNumber, matchTag, MAX_TAG_LENGTH, normaliseTag } from "./tag-names";

/**
 * The one-off tagging of media that came in untagged (#124): tags worked out from where each photo
 * or video is used, plus a few from looking at each photo, kept as suggestions until someone looks
 * them over and applies them. Running it again keeps what was seen and skips applied items.
 */

/** Words in a gallery's title that make good tags on their own. */
const TITLE_WORDS = ["live", "promo", "backstage", "rehearsal", "studio", "tour", "festival", "soundcheck", "interview", "reunion", "tv", "radio", "fans", "crowd"];

/** Tags offered to whatever looks at the photos, besides the Artist's own, so suggestions agree with each other. */
const STARTER_TAGS = [...TITLE_WORDS, "band", "portrait", "on stage", "audience", "poster", "artwork", "memorabilia", "black and white"];

/** The tag every item gets when nothing else says what it is, so nothing is left untagged. */
export const FALLBACK_TAG = "archive";

/** The most tags kept from looking at one photo. */
const MAX_SEEN_TAGS = 3;

/** The longest suggested alt text kept (the limit alt text is moving to, #120). */
export const MAX_SUGGESTED_ALT = 250;

/** What whoever looks at a photo is asked for: by Claude over the API, or by hand (hand-describer.ts). */
export const LOOKING_INSTRUCTIONS = `You help tag a band's photo archive so staff can find photos later.
Look at the photo and give:
- tags: up to 3 tags from the known list for what kind of photo it is (for example on stage, backstage, crowd, promo, studio). Use only tags from the known list. Never name or guess who anyone is.
- altText: one plain sentence (under 250 characters) saying what the photo shows, for people who can't see it. Describe people by what they are doing ("a singer at a microphone"), never by who they might be. Don't start with "Image of" or "Photo of".`;

/**
 * Looks at one photo and suggests tags from `knownTags` and alt text. No tags and no alt text when it
 * declines to; null when it couldn't look (a failed request), so a later run tries again.
 */
export type PhotoDescriber = {
  describe(input: { mediaId: string; bytes: Uint8Array; contentType: string; knownTags: readonly string[]; context: readonly string[] }): Promise<{
    tags: string[];
    altText: string | null;
  } | null>;
};

/** Each media item's tags from where it is used: gallery title words and year, News cover, Line-up photo, Release artwork. */
async function usageTags(db: Db, artistId: string) {
  const found = new Map<string, string[]>();
  const add = (mediaId: string | null | undefined, ...tags: string[]) => {
    if (!mediaId) return;
    found.set(mediaId, [...new Set([...(found.get(mediaId) ?? []), ...tags])]);
  };
  const fromTitle = (title: string, date: string) => [
    ...TITLE_WORDS.filter((word) => new RegExp(`\\b${word}\\b`, "i").test(title)),
    date.slice(0, 4),
  ];
  for (const gallery of await db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artistId))) {
    const tags = fromTitle(gallery.title, gallery.date);
    add(gallery.cover, ...tags);
    for (const photo of gallery.photos) add(photo.media, ...tags);
  }
  for (const gallery of await db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artistId))) {
    const tags = fromTitle(gallery.title, gallery.date);
    add(gallery.cover, ...tags);
    for (const video of gallery.videos) if (video.source === "upload") add(video.ref, ...tags);
  }
  for (const post of await db.select({ cover: newsPosts.coverImage }).from(newsPosts).where(eq(newsPosts.artistId, artistId))) add(post.cover, "news");
  for (const member of await db.select({ photo: lineupMembers.photo }).from(lineupMembers).where(eq(lineupMembers.artistId, artistId))) add(member.photo, "band members");
  for (const release of await db.select({ artwork: releases.artwork }).from(releases).where(eq(releases.artistId, artistId))) add(release.artwork, "artwork");
  return found;
}

/**
 * Tags seen in a photo, kept only where they are (or are close to) a known tag, as that tag: a new
 * word, which could name or describe a person, is never suggested.
 */
function knownTagsOnly(tags: readonly string[], known: readonly string[]) {
  const kept = tags.map(normaliseTag).flatMap((tag) => {
    if (!tag || !hasLetterOrNumber(tag) || tag.length > MAX_TAG_LENGTH) return [];
    const match = matchTag(tag, known);
    return match ? [match.tag] : [];
  });
  return [...new Set(kept)];
}

/** Untagged media: the condition, on `media`, that it has no tags. */
const untaggedSql = sql`not exists (select 1 from ${mediaItemTags} it where it.media_id = ${media.id})`;

/** The copy of a photo to look at: the largest stored size up to 1024 pixels wide. */
function lookingWidth(item: MediaItem) {
  return item.variants.filter((width) => width <= 1024).pop() ?? item.variants[0];
}

/**
 * Suggest tags for every photo and video of the Artist that has none and hasn't had suggestions
 * applied. `describer` (when given) looks at each photo not looked at before.
 */
export async function suggestMediaTags(db: Db, artistId: string, options: { describer?: PhotoDescriber; storage?: MediaStorage } = {}) {
  const untagged = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.artistId, artistId),
        inArray(media.kind, ["image", "video"]),
        untaggedSql,
        sql`not exists (select 1 from ${mediaTagSuggestions} s where s.media_id = ${media.id} and s.applied_at is not null)`,
      ),
    )
    .orderBy(asc(media.createdAt), asc(media.id));
  const usage = await usageTags(db, artistId);
  const known = [
    ...new Set([...(await db.select({ name: mediaTags.name }).from(mediaTags).where(eq(mediaTags.artistId, artistId))).map((tag) => tag.name), ...STARTER_TAGS]),
  ];
  const earlier = new Map(
    (await db.select().from(mediaTagSuggestions).where(eq(mediaTagSuggestions.artistId, artistId))).map((one) => [one.mediaId, one]),
  );
  let looked = 0;
  for (const item of untagged) {
    const fromUsage = usage.get(item.id) ?? [];
    const before = earlier.get(item.id);
    let visionTags = before?.visionTags ?? null;
    let altText = before?.altText ?? null;
    const width = item.kind === "image" ? lookingWidth(item) : undefined;
    if (visionTags === null && options.describer && width) {
      const file = await readMediaFile(db, artistId, item.id, `w${width}.webp`, { storage: options.storage });
      const seen = file ? await options.describer.describe({ mediaId: item.id, bytes: file.bytes, contentType: file.contentType, knownTags: known, context: fromUsage }) : null;
      if (seen) {
        looked += 1;
        visionTags = knownTagsOnly(seen.tags, known).slice(0, MAX_SEEN_TAGS);
        altText = seen.altText?.trim().slice(0, MAX_SUGGESTED_ALT) || null;
      }
    }
    const row = { usageTags: fromUsage, visionTags, altText };
    await db
      .insert(mediaTagSuggestions)
      .values({ mediaId: item.id, artistId, ...row })
      .onConflictDoUpdate({ target: mediaTagSuggestions.mediaId, set: row });
  }
  log.info("media.tags_suggested", { artistId, suggested: untagged.length, looked });
  return { suggested: untagged.length, looked };
}

/** The suggestions waiting to be applied, for items still untagged: each item with its suggested tags (never none) and alt text (only where it has none). */
export async function listTagSuggestions(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-tags");
  const rows = await db
    .select({ item: media, suggestion: mediaTagSuggestions })
    .from(mediaTagSuggestions)
    .innerJoin(media, eq(media.id, mediaTagSuggestions.mediaId))
    .where(
      and(
        eq(mediaTagSuggestions.artistId, artistId),
        isNull(mediaTagSuggestions.appliedAt),
        untaggedSql,
      ),
    )
    .orderBy(asc(media.createdAt), asc(media.id));
  return rows.map(({ item, suggestion }) => {
    const tags = [...new Set([...suggestion.usageTags, ...(suggestion.visionTags ?? [])])];
    return { item, tags: tags.length > 0 ? tags : [FALLBACK_TAG], altText: needsAltText(item) ? suggestion.altText : null };
  });
}

/** One item's tags (and alt text, used only where the item has none) as chosen on the review screen. */
export type TagChoice = { mediaId: string; tags: readonly string[]; altText: string | null };

/**
 * Apply the chosen suggestions, all or none: each item gets its tags and, if it has none, the alt
 * text. Only items still waiting (untagged, suggestion not yet applied) are changed, so sending the
 * same choices again changes nothing. Returns how many were applied.
 */
export async function applyTagSuggestions(db: Db, actor: Actor, artistId: string, choices: readonly TagChoice[]) {
  await requireOnArtist(db, actor, artistId, "manage-tags");
  let applied = 0;
  await db.transaction(async (tx) => {
    for (const choice of choices) {
      const [waiting] = await tx
        .select({ item: media })
        .from(mediaTagSuggestions)
        .innerJoin(media, eq(media.id, mediaTagSuggestions.mediaId))
        .where(and(eq(mediaTagSuggestions.mediaId, choice.mediaId), eq(mediaTagSuggestions.artistId, artistId), isNull(mediaTagSuggestions.appliedAt), untaggedSql))
        .for("update");
      if (!waiting) continue;
      const { item } = waiting;
      try {
        // Shown on the review screen first, so a tag close to another is meant.
        await setMediaTags(tx, artistId, item, { names: [...choice.tags], createSimilar: true });
        const altText = checkedAltText(choice.altText ?? undefined, item.filename);
        if (altText && needsAltText(item)) await tx.update(media).set({ altText }).where(eq(media.id, item.id));
      } catch (error) {
        // Say which item, so the screen can point to it.
        if (error instanceof WorkspaceError) throw new WorkspaceError(error.code, error.field, item.id);
        throw error;
      }
      await tx.update(mediaTagSuggestions).set({ appliedAt: new Date() }).where(eq(mediaTagSuggestions.mediaId, item.id));
      applied += 1;
    }
  });
  log.info("media.tag_suggestions_applied", { artistId, count: applied });
  return applied;
}

/** Suggestions in groups by their first tag (most items first), for looking over a group at a time. */
export function groupByFirstTag<T extends { tags: readonly string[] }>(suggestions: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const one of suggestions) groups.set(one.tags[0], [...(groups.get(one.tags[0]) ?? []), one]);
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}
