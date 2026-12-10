import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, gigs, gigStatus, type GigDraft, type GigStatus } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { containing } from "../db/like";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { isRealDate, linesOf, optionalLink } from "./fields";
import { gigName } from "./gig-names";
import { slugFromInput, slugify } from "./slugs";

export { GIG_STATUS_LABELS, gigName } from "./gig-names";

/**
 * Gigs (CONTEXT.md: Gig), managed by Editors and owners for an Artist and
 * shown on every Site of that Artist (ADR 0001). Changes go to a Draft first
 * (src/content/draft-engine.ts) and visitors see a Gig only once it is
 * published. Whether a Gig is upcoming or in the archive follows from its
 * date (UK time).
 */

export type GigRow = typeof gigs.$inferSelect;
export type GigEditStatus = EditStatus;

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

/** The Artist's Gigs for the admin list, newest date first, 100 to a page, optionally one year or a venue. */
export async function listGigs(db: Db, actor: Actor, artistId: string, filter: { year?: string; venue?: string; page?: number } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  // Staff see a Gig as its Draft says, so they search and sort it that way too.
  const shownDate = sql`coalesce((${gigs.draft}->>'date')::date, ${gigs.date})`;
  const shownVenue = sql`coalesce(${gigs.draft}->>'venue', ${gigs.venue})`;
  const where = and(
    eq(gigs.artistId, artistId),
    filter.year && /^\d{4}$/.test(filter.year) ? sql`extract(year from ${shownDate}) = ${Number(filter.year)}` : undefined,
    filter.venue?.trim() ? sql`${shownVenue} ilike ${containing(filter.venue.trim())}` : undefined,
  );
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(gigs).where(where);
  const pageCount = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  const page = Math.min(Math.max(1, filter.page ?? 1), pageCount);
  const rows = await db
    .select()
    .from(gigs)
    .where(where)
    .orderBy(desc(shownDate), desc(gigs.id))
    .limit(ADMIN_PAGE_SIZE)
    .offset((page - 1) * ADMIN_PAGE_SIZE);
  return {
    gigs: rows.map((row) => {
      const shown = row.draft ?? row;
      return { id: row.id, date: shown.date, name: gigName(shown), status: shown.status, editStatus: gigEditStatus(row) };
    }),
    total,
    page,
    pageCount,
  };
}

export const gigEditStatus: (row: Pick<GigRow, "publishedAt" | "draft">) => GigEditStatus = editStatusOf;

const engine = draftEngine<GigRow, GigDraft>({
  table: gigs,
  kind: "gig",
  notFound: "gig-not-found",
  slugIndex: "gigs_artist_slug_unique",
  liveDraft,
});

/** Add a Gig: a Draft only, until published. */
export async function createGig(db: Db, actor: Actor, artistId: string, input: GigDraftInput) {
  return engine.create(db, actor, artistId, gigFieldsFromInput(input), { slugTyped: input.slug.trim() !== "" });
}

/** A Gig as its editor sees it: the Draft if there is one, else the live Gig. */
export const editableGig = engine.editable;

/** Save the form to the Gig's Draft. */
export async function saveGigDraft(db: Db, actor: Actor, artistId: string, gigId: string, input: GigDraftInput) {
  return engine.save(db, actor, artistId, gigId, gigFieldsFromInput(input));
}

/** Make the Gig's Draft live on every Site of the Artist. */
export const publishGig = engine.publish;
/** Take a Gig off every Site, keeping it as a Draft. */
export const unpublishGig = engine.unpublish;
/** Throw away a live Gig's unpublished changes. */
export const discardGigDraft = engine.discard;
/** Delete a Gig for good, from every Site. */
export const deleteGig = engine.remove;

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
    ticketUrl: optionalLink(input.ticketUrl, "ticket-link-invalid", "ticketUrl"),
    status,
    supportActs: linesOf(input.supportActs, { maxLines: 20, maxLength: 200 }, "gig-list-too-long", "supportActs"),
    setList: linesOf(input.setList, { maxLines: 100, maxLength: 200 }, "gig-list-too-long", "setList"),
    galleryUrl: optionalLink(input.galleryUrl, "gallery-link-invalid", "galleryUrl", { sitePaths: true }),
  };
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
