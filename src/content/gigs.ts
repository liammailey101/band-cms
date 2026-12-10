import { and, desc, eq, ilike, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { artists, gigs, gigStatus, type GigDraft, type GigStatus } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { firstFreeSlug, lockArtistForSlugs, slugFromInput, slugify, slugsInUse } from "./slugs";

/**
 * Gigs (CONTEXT.md: Gig), managed by Editors and owners for an Artist and
 * shown on every Site of that Artist (ADR 0001). Like News posts, changes go
 * to a Draft first and visitors see a Gig only once it is published. Whether
 * a Gig is upcoming or in the archive follows from its date (UK time).
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type GigRow = typeof gigs.$inferSelect;
export type GigEditStatus = "draft" | "published" | "changed";

export const GIG_STATUS_LABELS: Record<GigStatus, string> = {
  "tickets-soon": "Tickets soon",
  "on-sale": "On sale",
  "sold-out": "Sold out",
  free: "Free entry",
  postponed: "Postponed",
  cancelled: "Cancelled",
};

export type GigDraftInput = {
  slug: string;
  date: string;
  time: string;
  venue: string;
  city: string;
  country: string;
  ticketUrl: string;
  status: string;
  /** One per line. */
  supportActs: string;
  /** One song per line, in order. */
  setList: string;
  galleryUrl: string;
};

const ADMIN_PAGE_SIZE = 100;

/** "Ulster Hall, Belfast": how a Gig is named in lists and titles. */
export function gigName(gig: Pick<GigDraft, "venue" | "city">) {
  return gig.city ? `${gig.venue}, ${gig.city}` : gig.venue;
}

/** The Artist's Gigs for the admin list, newest date first, 100 to a page, optionally one year or a venue. */
export async function listGigs(db: Db, actor: Actor, artistId: string, filter: { year?: string; venue?: string; page?: number } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const where = and(
    eq(gigs.artistId, artistId),
    filter.year && /^\d{4}$/.test(filter.year) ? sql`extract(year from ${gigs.date}) = ${Number(filter.year)}` : undefined,
    filter.venue?.trim() ? ilike(gigs.venue, `%${escapeLike(filter.venue.trim())}%`) : undefined,
  );
  const page = Math.max(1, filter.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(gigs)
      .where(where)
      .orderBy(desc(gigs.date), desc(gigs.id))
      .limit(ADMIN_PAGE_SIZE)
      .offset((page - 1) * ADMIN_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(gigs).where(where),
  ]);
  return {
    gigs: rows.map((row) => {
      const shown = row.draft ?? row;
      return { id: row.id, date: shown.date, name: gigName(shown), status: shown.status, editStatus: gigEditStatus(row) };
    }),
    total,
    pageCount: Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE)),
  };
}

export function gigEditStatus(row: Pick<GigRow, "publishedAt" | "draft">): GigEditStatus {
  if (!row.publishedAt) return "draft";
  return row.draft ? "changed" : "published";
}

/** Add a Gig: a Draft only, until published. */
export async function createGig(db: Db, actor: Actor, artistId: string, input: GigDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = gigFieldsFromInput(input);
  const gig = await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const used = slugsInUse(await tx.select({ slug: gigs.slug, draft: gigs.draft }).from(gigs).where(eq(gigs.artistId, artistId)));
    const slug = input.slug.trim() ? fields.slug : firstFreeSlug(used, fields.slug);
    if (input.slug.trim() && used.has(slug)) throw new WorkspaceError("slug-taken", "slug");
    const draft: GigDraft = { ...fields, slug };
    const [created] = await tx
      .insert(gigs)
      .values({ artistId, ...draft, draft, createdBy: actor.id })
      .returning({ id: gigs.id });
    return created;
  });
  log.info("gig.created", { artistId, gigId: gig.id });
  return gig;
}

/** A Gig as its editor sees it: the Draft if there is one, else the live Gig. */
export async function editableGig(db: Db, actor: Actor, artistId: string, gigId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await gigOf(db, artistId, gigId);
  return { id: row.id, artistId: row.artistId, draft: row.draft ?? liveDraft(row), hasDraft: row.draft !== null, status: gigEditStatus(row) };
}

/** Save the form to the Gig's Draft. A Gig never published follows its Draft everywhere, as News posts do. */
export async function saveGigDraft(db: Db, actor: Actor, artistId: string, gigId: string, input: GigDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const row = await gigOf(tx, artistId, gigId, { lock: true });
    const draft = gigFieldsFromInput(input);
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    await tx.update(gigs).set(row.publishedAt ? { draft } : { ...draft, draft }).where(eq(gigs.id, row.id));
  });
  log.info("gig.draft_saved", { artistId, gigId });
}

/** Make the Gig's Draft live on every Site of the Artist. */
export async function publishGig(db: Db, actor: Actor, artistId: string, gigId: string, options: { now?: Date } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const row = await gigOf(tx, artistId, gigId, { lock: true });
    if (!row.draft && row.publishedAt) throw new WorkspaceError("nothing-to-publish");
    const draft = row.draft ?? liveDraft(row);
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    await tx
      .update(gigs)
      .set({ ...draft, publishedAt: row.publishedAt ?? options.now ?? new Date(), draft: null })
      .where(eq(gigs.id, row.id));
  });
  log.info("gig.published", { artistId, gigId });
}

/** Take a Gig off every Site, keeping it as a Draft. */
export async function unpublishGig(db: Db, actor: Actor, artistId: string, gigId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  await db.transaction(async (tx) => {
    const row = await gigOf(tx, artistId, gigId, { lock: true });
    if (!row.publishedAt) return;
    const draft = row.draft ?? liveDraft(row);
    await tx.update(gigs).set({ ...draft, publishedAt: null, draft }).where(eq(gigs.id, row.id));
  });
  log.info("gig.unpublished", { artistId, gigId });
}

/** Throw away a live Gig's unpublished changes. */
export async function discardGigDraft(db: Db, actor: Actor, artistId: string, gigId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await gigOf(db, artistId, gigId);
  if (!row.publishedAt || !row.draft) return;
  await db.update(gigs).set({ draft: null }).where(eq(gigs.id, row.id));
  log.info("gig.draft_discarded", { artistId, gigId });
}

/** Delete a Gig for good, from every Site. */
export async function deleteGig(db: Db, actor: Actor, artistId: string, gigId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await gigOf(db, artistId, gigId);
  await db.delete(gigs).where(eq(gigs.id, row.id));
  log.info("gig.deleted", { artistId, gigId });
}

/** The Artist whose Gigs these are, for those who may manage them. */
export async function gigsArtist(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  if (!artist) throw new WorkspaceError("artist-not-found");
  return artist;
}

/** "2026-12-10-ulster-hall": a Gig's usual URL name, from its date and venue. */
export function defaultGigSlug(gig: Pick<GigDraft, "date" | "venue">) {
  return slugify(`${gig.date} ${gig.venue}`, gig.date);
}

/** The form's values, checked. The URL name is made from the date and venue when left empty. */
export function gigFieldsFromInput(input: GigDraftInput): GigDraft {
  const date = input.date.trim();
  if (!isRealDate(date)) throw new WorkspaceError("gig-date-invalid", "date");
  const time = input.time.trim() || null;
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new WorkspaceError("gig-time-invalid", "time");
  const venue = input.venue.trim();
  if (!venue) throw new WorkspaceError("gig-venue-missing", "venue");
  if (venue.length > 200) throw new WorkspaceError("name-too-long", "venue");
  const city = input.city.trim();
  const country = input.country.trim();
  if (city.length > 100) throw new WorkspaceError("name-too-long", "city");
  if (country.length > 100) throw new WorkspaceError("name-too-long", "country");
  const status = input.status as GigStatus;
  if (!(gigStatus.enumValues as readonly string[]).includes(status)) throw new WorkspaceError("gig-status-invalid", "status");
  return {
    slug: input.slug.trim() ? slugFromInput(input.slug, "") : defaultGigSlug({ date, venue }),
    date,
    time,
    venue,
    city,
    country,
    ticketUrl: optionalLink(input.ticketUrl, "ticketUrl", { httpsOnly: true }),
    status,
    supportActs: lines(input.supportActs, 20, 200, "supportActs"),
    setList: lines(input.setList, 100, 200, "setList"),
    galleryUrl: optionalLink(input.galleryUrl, "galleryUrl", { httpsOnly: false }),
  };
}

function lines(text: string, maxLines: number, maxLength: number, field: string) {
  const found = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (found.length > maxLines || found.some((line) => line.length > maxLength)) throw new WorkspaceError("gig-list-too-long", field);
  return found;
}

/** An https address, or (unless `httpsOnly`) a path on the Site such as /gallery/belfast-1979; null when empty. */
function optionalLink(text: string, field: string, { httpsOnly }: { httpsOnly: boolean }) {
  const link = text.trim();
  if (!link) return null;
  const ok = link.length <= 500 && (/^https:\/\/[^\s"<>]+$/.test(link) || (!httpsOnly && /^\/(?!\/)[^\s"<>]*$/.test(link)));
  if (!ok) throw new WorkspaceError(httpsOnly ? "ticket-link-invalid" : "gallery-link-invalid", field);
  return link;
}

function isRealDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function liveDraft(row: GigRow): GigDraft {
  return {
    slug: row.slug,
    date: row.date,
    time: row.time,
    venue: row.venue,
    city: row.city,
    country: row.country,
    ticketUrl: row.ticketUrl,
    status: row.status,
    supportActs: row.supportActs,
    setList: row.setList,
    galleryUrl: row.galleryUrl,
  };
}

async function gigOf(db: Db | Tx, artistId: string, gigId: string, options: { lock?: boolean } = {}) {
  if (!isUuid(gigId)) throw new WorkspaceError("gig-not-found");
  const query = db.select().from(gigs).where(and(eq(gigs.id, gigId), eq(gigs.artistId, artistId)));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new WorkspaceError("gig-not-found");
  return row;
}

async function requireSlugFree(tx: Tx, artistId: string, slug: string, exceptGigId: string) {
  const others = await tx
    .select({ slug: gigs.slug, draft: gigs.draft })
    .from(gigs)
    .where(and(eq(gigs.artistId, artistId), ne(gigs.id, exceptGigId)));
  if (slugsInUse(others).has(slug)) throw new WorkspaceError("slug-taken", "slug");
}

async function withSlugConflictsRefused<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(work);
  } catch (error) {
    if (isUniqueViolation(error, "gigs_artist_slug_unique")) throw new WorkspaceError("slug-taken", "slug");
    throw error;
  }
}

export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
