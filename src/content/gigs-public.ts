import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lt, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { gigs, type GigStatus } from "../db/schema";
import { containing } from "../db/like";
import { EXAMPLE_ITEM_ID } from "./example-item";

/**
 * Gigs as Sites show them: published Gigs of the Site's own Artist. Upcoming
 * means on or after today, the archive before today, both by the UK date
 * (`today` is a day such as "2026-12-10", from isoSiteDate in src/content/dates.ts).
 */

export type SiteGig = {
  id: string;
  slug: string;
  date: string;
  time: string | null;
  venue: string;
  city: string;
  country: string;
  ticketUrl: string | null;
  status: GigStatus;
  supportActs: string[];
  setList: string[];
  galleryUrl: string | null;
};

type Reader = Pick<Db, "select" | "selectDistinct">;

const columns = {
  id: gigs.id,
  slug: gigs.slug,
  date: gigs.date,
  time: gigs.time,
  venue: gigs.venue,
  city: gigs.city,
  country: gigs.country,
  ticketUrl: gigs.ticketUrl,
  status: gigs.status,
  supportActs: gigs.supportActs,
  setList: gigs.setList,
  galleryUrl: gigs.galleryUrl,
};

const live = (artistId: string) => and(eq(gigs.artistId, artistId), isNotNull(gigs.publishedAt));

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const liveGigsWhere = live;

const upcoming = (artistId: string, today: string) => and(live(artistId), gte(gigs.date, today));
const soonestFirst = [asc(gigs.date), sql`${gigs.time} asc nulls last`, asc(gigs.id)];

/** The next Gigs from today on, soonest first; `goingAhead` leaves out cancelled and postponed ones. */
export async function upcomingGigs(db: Reader, artistId: string, today: string, limit: number, options: { goingAhead?: boolean } = {}): Promise<SiteGig[]> {
  return db
    .select(columns)
    .from(gigs)
    .where(and(upcoming(artistId, today), options.goingAhead ? notInArray(gigs.status, ["cancelled", "postponed"]) : undefined))
    .orderBy(...soonestFirst)
    .limit(limit);
}

/** One page of upcoming Gigs, soonest first, and how many there are in all. */
export async function upcomingGigsPage(db: Reader, artistId: string, today: string, page: { limit: number; offset: number }): Promise<{ gigs: SiteGig[]; total: number }> {
  const where = upcoming(artistId, today);
  const [rows, [{ total }]] = await Promise.all([
    db.select(columns).from(gigs).where(where).orderBy(...soonestFirst).limit(page.limit).offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(gigs).where(where),
  ]);
  return { gigs: rows, total };
}

export type ArchiveFilter = { year?: number; venue?: string };

function archiveWhere(artistId: string, today: string, filter: ArchiveFilter) {
  return and(
    live(artistId),
    lt(gigs.date, today),
    filter.year ? sql`extract(year from ${gigs.date}) = ${filter.year}` : undefined,
    filter.venue ? ilike(gigs.venue, containing(filter.venue)) : undefined,
  );
}

/** One page of past Gigs, newest first, optionally one year or venues matching a search; and how many match in all. */
export async function pastGigs(
  db: Reader,
  artistId: string,
  today: string,
  query: ArchiveFilter & { limit: number; offset: number },
): Promise<{ gigs: SiteGig[]; total: number }> {
  const where = archiveWhere(artistId, today, query);
  const [rows, [{ total }]] = await Promise.all([
    db.select(columns).from(gigs).where(where).orderBy(desc(gigs.date), desc(gigs.id)).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(gigs).where(where),
  ]);
  return { gigs: rows, total };
}

/** The years that have past Gigs, newest first, for the archive's year filter. */
export async function pastGigYears(db: Reader, artistId: string, today: string): Promise<number[]> {
  const rows = await db
    .selectDistinct({ year: sql<number>`extract(year from ${gigs.date})::int` })
    .from(gigs)
    .where(archiveWhere(artistId, today, {}))
    .orderBy(desc(sql`extract(year from ${gigs.date})::int`));
  return rows.map((r) => r.year);
}

/** Past Gigs played on today's day and month in earlier years, newest first. Outside leap years, 29 February's Gigs show on 28 February. */
export async function gigsOnThisDay(db: Reader, artistId: string, today: string, limit: number): Promise<SiteGig[]> {
  const days = onThisDayDates(today);
  return db
    .select(columns)
    .from(gigs)
    .where(and(live(artistId), lt(gigs.date, today), inArray(sql`to_char(${gigs.date}, 'MM-DD')`, days)))
    .orderBy(desc(gigs.date))
    .limit(limit);
}

/** The Artist's published Gig with this URL name, if any. */
export async function liveGig(db: Reader, artistId: string, slug: string): Promise<SiteGig | null> {
  const [row] = await db.select(columns).from(gigs).where(and(live(artistId), eq(gigs.slug, slug)));
  return row ?? null;
}

/** A Gig to fill a gig Detail layout's preview: the next one, else the latest past one, else a made-up example. Never an unpublished Gig. */
export async function sampleGig(db: Reader, artistId: string, today: string): Promise<SiteGig> {
  const [next] = await upcomingGigs(db, artistId, today, 1);
  if (next) return next;
  const { gigs: [latest] } = await pastGigs(db, artistId, today, { limit: 1, offset: 0 });
  return (
    latest ?? {
      id: EXAMPLE_ITEM_ID,
      slug: "example-gig",
      date: today,
      time: "20:00",
      venue: "Example Hall",
      city: "Belfast",
      country: "UK",
      ticketUrl: null,
      status: "on-sale",
      supportActs: ["Example support act"],
      setList: ["First song", "Second song", "Encore"],
      galleryUrl: "#sample-photos",
    }
  );
}

/** The month-days ("12-10") whose Gigs count as on this day for `today` ("2026-12-10"). */
export function onThisDayDates(today: string) {
  const [year, monthDay] = [Number(today.slice(0, 4)), today.slice(5)];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return monthDay === "02-28" && !leap ? ["02-28", "02-29"] : [monthDay];
}

/** The item as its Draft would show it, for a private preview of that item (#255): the live one with the Draft's changes. Null if the Artist has no such item. */
export async function draftGig(db: Reader, artistId: string, id: string): Promise<SiteGig | null> {
  const [row] = await db.select({ ...columns, draft: gigs.draft }).from(gigs).where(and(eq(gigs.artistId, artistId), eq(gigs.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return { ...live, ...draft } as SiteGig;
}
