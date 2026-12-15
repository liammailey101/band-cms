import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { attentionChecks, attentionDirty, attentionFlags } from "../db/schema";
import type { FormProblem } from "../admin/forms/problems";

/**
 * Stored Needs attention (#155). Triggers mark an item out of date whenever it, its Page's Components or a
 * media item it shows changes (attention_dirty); the list filter first works out again just those items by
 * the publish rules, then reads attention_flags in one indexed query.
 *
 * Bump this whenever the publish rules change (publish-rules.ts, a Component's publish checks): every
 * Artist's stored answers are then worked out again, once, the next time each list is filtered.
 */
export const ATTENTION_RULES_VERSION = 10;

/** The kinds kept: Content types, and Pages. The same names as media_usage's source kinds. */
export type AttentionKind = "news" | "gig" | "release" | "song" | "photo-gallery" | "video-gallery" | "page";

/** What each published item of the Artist (of `ids` when given) lacks, by id; whether it is live yet doesn't matter. */
export type PublishedProblems = (db: Pick<Db, "select">, artistId: string, ids?: string[]) => Promise<Map<string, FormProblem[]>>;

type Tx = Pick<Db, "select" | "insert" | "delete">;

/**
 * Bring the Artist's stored Needs attention for `kind` up to date before reading it. One transaction, so
 * marks taken off are put back if working the items out fails.
 */
export async function refreshAttention(db: Db, kind: AttentionKind, artistId: string, problemsOf: PublishedProblems) {
  await db.transaction(async (tx) => {
    const [checked] = await tx
      .select({ version: attentionChecks.rulesVersion })
      .from(attentionChecks)
      .where(and(eq(attentionChecks.artistId, artistId), eq(attentionChecks.sourceKind, kind)));
    if (checked?.version !== ATTENTION_RULES_VERSION) return workOutAll(tx, kind, artistId, problemsOf);

    const changed = await tx
      .delete(attentionDirty)
      .where(and(eq(attentionDirty.artistId, artistId), eq(attentionDirty.sourceKind, kind)))
      .returning({ id: attentionDirty.sourceId });
    if (changed.length === 0) return;
    const ids = changed.map((row) => row.id);
    const found = await problemsOf(tx, artistId, ids);
    await tx.delete(attentionFlags).where(and(eq(attentionFlags.sourceKind, kind), inArray(attentionFlags.sourceId, ids)));
    await flag(tx, kind, artistId, [...found.keys()]);
  });
}

/** The first time (or after the rules change): every published item, and nothing marked before now still counts. */
async function workOutAll(tx: Tx, kind: AttentionKind, artistId: string, problemsOf: PublishedProblems) {
  await tx.delete(attentionDirty).where(and(eq(attentionDirty.artistId, artistId), eq(attentionDirty.sourceKind, kind)));
  const found = await problemsOf(tx, artistId);
  await tx.delete(attentionFlags).where(and(eq(attentionFlags.artistId, artistId), eq(attentionFlags.sourceKind, kind)));
  await flag(tx, kind, artistId, [...found.keys()]);
  await tx
    .insert(attentionChecks)
    .values({ artistId, sourceKind: kind, rulesVersion: ATTENTION_RULES_VERSION })
    .onConflictDoUpdate({ target: [attentionChecks.artistId, attentionChecks.sourceKind], set: { rulesVersion: ATTENTION_RULES_VERSION } });
}

async function flag(db: Pick<Db, "insert">, kind: AttentionKind, artistId: string, ids: string[]) {
  if (ids.length > 0) await db.insert(attentionFlags).values(ids.map((sourceId) => ({ sourceKind: kind, sourceId, artistId }))).onConflictDoNothing();
}

/** Rows whose stored Needs attention is set, as a condition on the row's `id` column. Refresh first. */
export function flaggedWhere(kind: AttentionKind, id: PgColumn): SQL {
  return sql`exists (select 1 from ${attentionFlags} f where f.source_kind = ${kind} and f.source_id = ${id})`;
}
