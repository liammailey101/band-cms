import { and, asc, eq, gt, isNotNull, lte, ne, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { checkFields } from "../admin/forms/problems";
import type { PlusFeature } from "../billing/plus-feature";
import { planHasPlus, siteHasPlus } from "../billing/plus-check";
import { formatSiteDateTime, parseSiteDateTime } from "../content/dates";
import type { Db } from "../db/client";
import { pages, sites } from "../db/schema";
import { log } from "../observability/log";
import { editablePage } from "../page-builder/page-builder";

/**
 * Home takeovers (CONTEXT.md: Home takeover): a Page of a Plus Site booked to show at the Site's home
 * address from a start time to an end time (UK time), such as a launch page with a Countdown or a
 * splash page. Booked straight away, not through the Draft; the Page shows only while it is live.
 * Bookings on one Site never overlap, and moving the Site back to Standard cancels them.
 */

/** A booking as the admin shows it. */
export type BookedTakeover = { pageId: string; title: string; path: string; startsAt: Date; endsAt: Date; isLive: boolean };

/** "Launch (/launch), from 1 March 2027 at 09:00 to 2 March 2027 at 09:00": for the downgrade list and notices. */
export function describeTakeover(takeover: Pick<BookedTakeover, "title" | "path" | "startsAt" | "endsAt">) {
  return `${takeover.title} (${takeover.path}), from ${formatSiteDateTime(takeover.startsAt)} to ${formatSiteDateTime(takeover.endsAt)}`;
}

/** The Site's bookings that have not ended yet, soonest first. */
export async function bookedTakeovers(db: Pick<Db, "select">, siteId: string, now: Date): Promise<BookedTakeover[]> {
  const rows = await db
    .select({ pageId: pages.id, title: pages.title, path: pages.path, startsAt: pages.takeoverStartsAt, endsAt: pages.takeoverEndsAt, publishedAt: pages.publishedAt })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), isNotNull(pages.takeoverStartsAt), gt(pages.takeoverEndsAt, now)))
    .orderBy(asc(pages.takeoverStartsAt));
  return rows.map(({ publishedAt, startsAt, endsAt, ...row }) => ({ ...row, startsAt: startsAt!, endsAt: endsAt!, isLive: publishedAt !== null }));
}

/**
 * The address of the Page taking over the home address at `now`, if the Site is on Plus and the
 * booked Page is live; null when the usual home Page shows.
 */
export async function takeoverPathAt(db: Pick<Db, "select">, siteId: string, now: Date): Promise<string | null> {
  const [found] = await db
    .select({ path: pages.path, plan: sites.plan })
    .from(pages)
    .innerJoin(sites, eq(pages.siteId, sites.id))
    .where(and(eq(pages.siteId, siteId), isNotNull(pages.publishedAt), lte(pages.takeoverStartsAt, now), gt(pages.takeoverEndsAt, now)))
    .limit(1);
  return found && planHasPlus(found.plan) ? found.path : null;
}

/** The next time a booking starts or ends on any of the Artist's Sites, after `now`: a cached home page must be loaded again then. */
export function takeoverEdgesQuery(artistId: string, now: Date) {
  const at = now.toISOString();
  return sql`select min(least(case when p.takeover_starts_at > ${at} then p.takeover_starts_at end, case when p.takeover_ends_at > ${at} then p.takeover_ends_at end)) as at
    from ${pages} p join ${sites} s on s.id = p.site_id where s.artist_id = ${artistId} and p.takeover_ends_at > ${at}`;
}

/**
 * Book a Page to take over its Site's home address from `startsAt` to `endsAt` (datetime-local
 * values, UK time), replacing any booking it had. Designers, on Plus Sites only.
 */
export async function bookHomeTakeover(db: Db, actor: Actor, pageId: string, input: { startsAt: string; endsAt: string }, now = new Date()) {
  const page = await editablePage(db, actor, pageId);
  if (page.isHome || page.detailOf || page.isFrame) throw new WorkspaceError("takeover-not-allowed");
  const { startsAt, endsAt } = checkFields({
    startsAt: () => parseSiteDateTime(input.startsAt) ?? fail("takeover-start-invalid", "takeoverStartsAt"),
    endsAt: () => parseSiteDateTime(input.endsAt) ?? fail("takeover-end-invalid", "takeoverEndsAt"),
  });
  if (endsAt <= startsAt) throw new WorkspaceError("takeover-end-before-start", "takeoverEndsAt");
  if (endsAt <= now) throw new WorkspaceError("takeover-ended", "takeoverEndsAt");
  await db.transaction(async (tx) => {
    // One booking at a time per Site, so two can't both pass the overlap check.
    // The same lock a Plan change takes, so a Site moved to Standard meanwhile is refused.
    await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, page.site.id)).for("update");
    if (!(await siteHasPlus(tx, page.site.id))) throw new WorkspaceError("takeover-needs-plus");
    const [clash] = await tx
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.siteId, page.site.id), ne(pages.id, pageId), sql`${pages.takeoverStartsAt} < ${endsAt.toISOString()}`, gt(pages.takeoverEndsAt, startsAt)))
      .limit(1);
    if (clash) throw new WorkspaceError("takeover-overlaps", "takeoverStartsAt");
    await tx.update(pages).set({ takeoverStartsAt: startsAt, takeoverEndsAt: endsAt }).where(eq(pages.id, pageId));
  });
  log.info("page.takeover.booked", { artistId: page.site.artistId, siteId: page.site.id, pageId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() });
}

/** Cancel a Page's Home takeover booking, if it has one. */
export async function cancelHomeTakeover(db: Db, actor: Actor, pageId: string) {
  const page = await editablePage(db, actor, pageId);
  await db.update(pages).set(NO_BOOKING).where(eq(pages.id, pageId));
  log.info("page.takeover.cancelled", { artistId: page.site.artistId, siteId: page.site.id, pageId });
}

const NO_BOOKING = { takeoverStartsAt: null, takeoverEndsAt: null };

function fail(code: "takeover-start-invalid" | "takeover-end-invalid", field: string): never {
  throw new WorkspaceError(code, field);
}

/** Home takeovers as a Plus feature: moving back to Standard cancels every booking not yet over, after listing them. */
export const homeTakeoverFeature: PlusFeature = {
  name: "Home takeovers",
  async whatStops(db, siteId) {
    return (await bookedTakeovers(db, siteId, new Date())).map((takeover) => `${describeTakeover(takeover)}: this booking is cancelled`);
  },
  async stop(tx, siteId) {
    const cancelled = await tx
      .update(pages)
      .set(NO_BOOKING)
      .where(and(eq(pages.siteId, siteId), isNotNull(pages.takeoverStartsAt)))
      .returning({ id: pages.id });
    if (cancelled.length > 0) log.info("page.takeover.cancelled_on_standard", { siteId, pages: cancelled.length });
  },
};
