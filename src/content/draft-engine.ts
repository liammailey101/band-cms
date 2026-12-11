import { and, eq, ne } from "drizzle-orm";
import { rememberOldSlug } from "./old-slugs";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError, type WorkspaceErrorCode } from "../admin/workspace-error";
import { log } from "../observability/log";
import type { ContentType } from "../db/schema";
import { clearApproval, withdrawPendingApproval } from "./approval-records";
import { firstFreeSlug, lockArtistForSlugs, slugsInUse } from "./slugs";

/**
 * The Draft lifecycle shared by Content types whose live columns are exactly
 * their Draft's fields (Gigs, Releases): create, edit, publish, unpublish,
 * discard and delete, each checked against the Artist (ADR 0001) and logged
 * as `<kind>.<action>`.
 *
 * Every change goes to the Draft first; visitors see an item only once it is
 * published. An item never published has nothing live, so its live columns
 * follow its Draft: that keeps URL names unique among everything an Editor
 * might publish. News posts keep their own engine for scheduling.
 */

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Where an item stands: never published, live, or live with unpublished changes. */
export type EditStatus = "draft" | "published" | "changed";

type ContentTable = PgTable & { id: PgColumn; artistId: PgColumn; slug: PgColumn; draft: PgColumn };

type Config<Row, Draft> = {
  table: ContentTable;
  /** Which Content type, for its Approvals. */
  contentType: ContentType;
  /** The log prefix and id key: "gig" logs `gig.published` with `gigId`. */
  kind: string;
  notFound: WorkspaceErrorCode;
  /** The unique index on (artist_id, slug), whose violation means two saves raced for one URL name. */
  slugIndex: string;
  /** The live columns as a Draft. */
  liveDraft: (row: Row) => Draft;
  /** Checks before going live, such as images having alt text. */
  beforePublish?: (tx: Tx, artistId: string, draft: Draft) => Promise<void>;
};

type BaseRow<Draft> = { id: string; artistId: string; publishedAt: Date | null; draft: Draft | null };

export function editStatusOf(row: { publishedAt: Date | null; draft: unknown }): EditStatus {
  if (!row.publishedAt) return "draft";
  return row.draft ? "changed" : "published";
}

export function draftEngine<Row extends BaseRow<Draft>, Draft extends { slug: string }>(config: Config<Row, Draft>) {
  const { table, kind } = config;
  const idKey = `${kind}Id`;

  async function rowOf(db: Db | Tx, artistId: string, itemId: string, options: { lock?: boolean } = {}): Promise<Row> {
    if (!isUuid(itemId)) throw new WorkspaceError(config.notFound);
    const query = db.select().from(table as PgTable).where(and(eq(table.id, itemId), eq(table.artistId, artistId)));
    const [row] = options.lock ? await query.for("update") : await query;
    if (!row) throw new WorkspaceError(config.notFound);
    return row as unknown as Row;
  }

  async function slugsOf(tx: Tx, artistId: string, exceptId?: string) {
    const rows = await tx
      .select({ slug: table.slug, draft: table.draft })
      .from(table as PgTable)
      .where(and(eq(table.artistId, artistId), exceptId ? ne(table.id, exceptId) : undefined));
    return slugsInUse(rows as { slug: string; draft: { slug: string } | null }[]);
  }

  async function requireSlugFree(tx: Tx, artistId: string, slug: string, exceptId: string) {
    if ((await slugsOf(tx, artistId, exceptId)).has(slug)) throw new WorkspaceError("slug-taken", "slug");
  }

  async function slugSafe<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await db.transaction(work);
    } catch (error) {
      if (isUniqueViolation(error, config.slugIndex)) throw new WorkspaceError("slug-taken", "slug");
      throw error;
    }
  }

  function done(action: string, artistId: string, itemId: string) {
    log.info(`${kind}.${action}`, { artistId, [idKey]: itemId });
  }

  return {
    rowOf,

    /**
     * Add an item as a Draft. `slugTyped` says whether the Editor chose the
     * URL name (refused if taken) or it was made up (the first free one is used).
     */
    async create(db: Db, actor: Actor, artistId: string, fields: Draft, options: { slugTyped: boolean }) {
      await requireOnArtist(db, actor, artistId, "edit-content");
      const created = await slugSafe(db, async (tx) => {
        await lockArtistForSlugs(tx, artistId);
        const used = await slugsOf(tx, artistId);
        if (options.slugTyped && used.has(fields.slug)) throw new WorkspaceError("slug-taken", "slug");
        const draft = { ...fields, slug: options.slugTyped ? fields.slug : firstFreeSlug(used, fields.slug) };
        const [row] = await tx
          .insert(table)
          .values({ artistId, ...draft, draft, createdBy: actor.id } as never)
          .returning({ id: table.id });
        return row as { id: string };
      });
      done("created", artistId, created.id);
      return created;
    },

    /** An item as its editor sees it: the Draft if there is one, else the live item. */
    async editable(db: Db, actor: Actor, artistId: string, itemId: string) {
      await requireOnArtist(db, actor, artistId, "edit-content");
      const row = await rowOf(db, artistId, itemId);
      return { id: row.id, artistId: row.artistId, draft: row.draft ?? config.liveDraft(row), hasDraft: row.draft !== null, status: editStatusOf(row) };
    },

    /** Save checked fields to the item's Draft. */
    async save(db: Db, actor: Actor, artistId: string, itemId: string, draft: Draft) {
      await requireOnArtist(db, actor, artistId, "edit-content");
      await slugSafe(db, async (tx) => {
        await lockArtistForSlugs(tx, artistId);
        const row = await rowOf(tx, artistId, itemId, { lock: true });
        await requireSlugFree(tx, artistId, draft.slug, row.id);
        await tx
          .update(table)
          .set((row.publishedAt ? { draft } : { ...draft, draft }) as never)
          .where(eq(table.id, row.id));
        await withdrawPendingApproval(tx, config.contentType, row.id);
      });
      done("draft_saved", artistId, itemId);
    },

    /** Make the Draft live on every Site of the Artist. Any Approval waiting for it is over. */
    async publish(db: Db, actor: Actor, artistId: string, itemId: string, options: { now?: Date } = {}) {
      await requireOnArtist(db, actor, artistId, "publish-content");
      await slugSafe(db, async (tx) => {
        await lockArtistForSlugs(tx, artistId);
        const row = await rowOf(tx, artistId, itemId, { lock: true });
        if (!row.draft && row.publishedAt) throw new WorkspaceError("nothing-to-publish");
        const draft = row.draft ?? config.liveDraft(row);
        await config.beforePublish?.(tx, artistId, draft);
        await requireSlugFree(tx, artistId, draft.slug, row.id);
        const liveSlug = row.publishedAt ? (row as unknown as { slug: string }).slug : null;
        await rememberOldSlug(tx, { artistId, contentType: config.contentType, itemId: row.id, liveSlug, newSlug: draft.slug });
        await tx
          .update(table)
          .set({ ...draft, publishedAt: row.publishedAt ?? options.now ?? new Date(), draft: null } as never)
          .where(eq(table.id, row.id));
        await clearApproval(tx, config.contentType, row.id);
      });
      done("published", artistId, itemId);
    },

    /** Take an item off every Site, keeping it as a Draft. */
    async unpublish(db: Db, actor: Actor, artistId: string, itemId: string) {
      await requireOnArtist(db, actor, artistId, "publish-content");
      await db.transaction(async (tx) => {
        const row = await rowOf(tx, artistId, itemId, { lock: true });
        if (!row.publishedAt) return;
        const draft = row.draft ?? config.liveDraft(row);
        await tx
          .update(table)
          .set({ ...draft, publishedAt: null, draft } as never)
          .where(eq(table.id, row.id));
      });
      done("unpublished", artistId, itemId);
    },

    /** Throw away a live item's unpublished changes. One never published keeps its Draft: there is nothing to go back to. */
    async discard(db: Db, actor: Actor, artistId: string, itemId: string) {
      await requireOnArtist(db, actor, artistId, "edit-content");
      const row = await rowOf(db, artistId, itemId);
      if (!row.publishedAt || !row.draft) return;
      await db.transaction(async (tx) => {
        await tx.update(table).set({ draft: null } as never).where(eq(table.id, row.id));
        await clearApproval(tx, config.contentType, row.id);
      });
      done("draft_discarded", artistId, itemId);
    },

    /** Delete an item for good, from every Site. Deleting a live one takes the right to publish; a Draft never published, only the right to edit. */
    async remove(db: Db, actor: Actor, artistId: string, itemId: string) {
      await requireOnArtist(db, actor, artistId, "edit-content");
      const row = await rowOf(db, artistId, itemId);
      if (row.publishedAt) await requireOnArtist(db, actor, artistId, "publish-content");
      await db.transaction(async (tx) => {
        await tx.delete(table).where(eq(table.id, row.id));
        await clearApproval(tx, config.contentType, row.id);
      });
      done("deleted", artistId, itemId);
    },
  };
}
