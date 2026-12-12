import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { mediaItemTags, mediaTags, type MediaKind } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { hasLetterOrNumber, matchTag, MAX_TAG_LENGTH, needsTags, normaliseTag } from "./tag-names";

/**
 * Media tags: each Artist's own words to find its media by. Photos and videos need at least one;
 * other files may have some. A typed tag that is the same as an existing one apart from case,
 * spaces or punctuation is that tag; one close to an existing tag is refused unless `createSimilar`.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Tags typed for a media item: names as typed, and whether to create names close to an existing tag anyway. */
export type TagInput = { names: readonly string[]; createSimilar: boolean };

/** The tags typed in a form's `tags` fields, each of which may hold several separated by commas. */
export function tagNamesFrom(values: readonly string[]) {
  return [...new Set(values.flatMap((value) => value.split(",")).map(normaliseTag).filter(Boolean))];
}

/** Check a tag name as it will be stored. */
function checkedName(raw: string) {
  const name = normaliseTag(raw);
  if (name.length > MAX_TAG_LENGTH) throw new WorkspaceError("tag-too-long", "tags");
  if (!hasLetterOrNumber(name)) throw new WorkspaceError("tag-invalid", "tags");
  return name;
}

/** The typed tags, refused when a photo or video has none, or one is close to an Artist's tag (until `createSimilar` says it is meant). */
function typedTags(item: { kind: MediaKind }, input: TagInput, known: string[]) {
  const typed = [...new Set(input.names.map(checkedName))];
  if (typed.length === 0 && needsTags(item.kind)) throw new WorkspaceError("tags-missing", "tags");
  for (const name of typed) {
    const match = matchTag(name, known);
    if (match?.kind === "close" && !input.createSimilar) throw new WorkspaceError("tag-similar", "tags", JSON.stringify([name, match.tag]));
  }
  return typed;
}

/** Check tags before saving them, so a form can list a tag problem with its others. setMediaTags checks again as it saves. */
export async function checkMediaTags(db: Pick<Db, "select">, artistId: string, item: { kind: MediaKind }, input: TagInput) {
  const known = await db.select({ name: mediaTags.name }).from(mediaTags).where(eq(mediaTags.artistId, artistId));
  typedTags(item, input, known.map((tag) => tag.name));
}

/**
 * Give a media item exactly the typed tags, creating new ones. Photos and videos must keep one.
 * Run inside the transaction that saves the item, so a refusal leaves it as it was.
 */
export async function setMediaTags(tx: Tx, artistId: string, item: { id: string; kind: MediaKind }, input: TagInput) {
  const existing = await tx.select({ id: mediaTags.id, name: mediaTags.name }).from(mediaTags).where(eq(mediaTags.artistId, artistId));
  const typed = typedTags(item, input, existing.map((tag) => tag.name));
  const ids = new Set<string>();
  for (const name of typed) {
    const match = matchTag(name, existing.map((tag) => tag.name));
    if (match?.kind === "same") {
      ids.add(existing.find((tag) => tag.name === match.tag)!.id);
      continue;
    }
    // Someone else may have just created it: then it is theirs to use.
    const [created] = (await tx.insert(mediaTags).values({ artistId, name }).onConflictDoNothing().returning({ id: mediaTags.id, name: mediaTags.name })).concat(
      await tx.select({ id: mediaTags.id, name: mediaTags.name }).from(mediaTags).where(and(eq(mediaTags.artistId, artistId), eq(mediaTags.name, name))),
    );
    existing.push(created);
    ids.add(created.id);
  }
  await tx.delete(mediaItemTags).where(eq(mediaItemTags.mediaId, item.id));
  if (ids.size > 0) await tx.insert(mediaItemTags).values([...ids].map((tagId) => ({ mediaId: item.id, tagId })));
}

/** The Artist's tags with how many items have each, most used first. */
export async function listTags(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "use-media");
  const used = count(mediaItemTags.mediaId);
  return db
    .select({ id: mediaTags.id, name: mediaTags.name, count: used })
    .from(mediaTags)
    .leftJoin(mediaItemTags, eq(mediaItemTags.tagId, mediaTags.id))
    .where(eq(mediaTags.artistId, artistId))
    .groupBy(mediaTags.id)
    .orderBy(desc(used), asc(mediaTags.name));
}

/** Each media item's tag names, A to Z. */
export async function tagsOfMedia(db: Pick<Db, "select">, mediaIds: readonly string[]) {
  const found = new Map<string, string[]>();
  if (mediaIds.length === 0) return found;
  const rows = await db
    .select({ mediaId: mediaItemTags.mediaId, name: mediaTags.name })
    .from(mediaItemTags)
    .innerJoin(mediaTags, eq(mediaTags.id, mediaItemTags.tagId))
    .where(inArray(mediaItemTags.mediaId, [...mediaIds]))
    .orderBy(asc(mediaTags.name));
  for (const row of rows) found.set(row.mediaId, [...(found.get(row.mediaId) ?? []), row.name]);
  return found;
}

async function tagOf(db: Db | Tx, artistId: string, tagId: string) {
  if (!isUuid(tagId)) throw new WorkspaceError("tag-not-found");
  const [tag] = await db.select().from(mediaTags).where(and(eq(mediaTags.id, tagId), eq(mediaTags.artistId, artistId)));
  if (!tag) throw new WorkspaceError("tag-not-found");
  return tag;
}

/** Rename a tag; every item keeps it. A name that is the same as another tag's is refused: merge into that one instead. */
export async function renameTag(db: Db, actor: Actor, artistId: string, tagId: string, newName: string) {
  await requireOnArtist(db, actor, artistId, "manage-tags");
  const tag = await tagOf(db, artistId, tagId);
  const name = checkedName(newName);
  const others = await db.select({ name: mediaTags.name }).from(mediaTags).where(and(eq(mediaTags.artistId, artistId), sql`${mediaTags.id} <> ${tag.id}`));
  if (matchTag(name, others.map((other) => other.name))?.kind === "same") throw new WorkspaceError("tag-exists", "name");
  try {
    await db.update(mediaTags).set({ name }).where(eq(mediaTags.id, tag.id));
  } catch (error) {
    // Another tag took the name since the check.
    if ((error as { cause?: { code?: string } }).cause?.code === "23505" || (error as { code?: string }).code === "23505") throw new WorkspaceError("tag-exists", "name");
    throw error;
  }
  log.info("media_tag.renamed", { artistId, tagId: tag.id });
}

/** Move every item tagged `fromId` to `intoId`, then remove `fromId`. */
export async function mergeTag(db: Db, actor: Actor, artistId: string, fromId: string, intoId: string) {
  await requireOnArtist(db, actor, artistId, "manage-tags");
  await db.transaction(async (tx) => {
    const from = await tagOf(tx, artistId, fromId);
    const into = await tagOf(tx, artistId, intoId);
    if (from.id === into.id) throw new WorkspaceError("tag-merge-same", "into");
    await tx.execute(sql`insert into media_item_tags (media_id, tag_id) select media_id, ${into.id} from media_item_tags where tag_id = ${from.id} on conflict do nothing`);
    await tx.delete(mediaTags).where(eq(mediaTags.id, from.id));
  });
  log.info("media_tag.merged", { artistId, tagId: fromId.toLowerCase(), intoTagId: intoId.toLowerCase() });
}

/** Delete a tag no item has. */
export async function deleteTag(db: Db, actor: Actor, artistId: string, tagId: string) {
  await requireOnArtist(db, actor, artistId, "manage-tags");
  const tag = await tagOf(db, artistId, tagId);
  // Checked and deleted in one statement, so an item tagged meanwhile keeps its tag.
  const deleted = await db
    .delete(mediaTags)
    .where(and(eq(mediaTags.id, tag.id), sql`not exists (select 1 from media_item_tags where tag_id = ${tag.id})`))
    .returning({ id: mediaTags.id });
  if (deleted.length === 0) throw new WorkspaceError("tag-in-use");
  log.info("media_tag.deleted", { artistId, tagId: tag.id });
}
