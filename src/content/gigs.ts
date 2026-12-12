import { requirePublishable, GIG_RULES, needsAttention } from "./publish-rules";
import { and, eq, sql } from "drizzle-orm";
import { checkFields, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { GIG_MESSAGES } from "@/admin/forms/messages";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import { gigs, gigStatus, type GigDraft, type GigStatus } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere, yearWhere } from "./content-list";
import { searchWhere } from "../db/like";
import { draftEngine, editStatusOf, type EditStatus } from "./draft-engine";
import { linesOf, optionalLink } from "./fields";
import { gigName } from "./gig-names";
import { slugify } from "./slugs";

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

/** The Artist's Gigs for the admin list, a page at a time, as the filter bar asks: newest date first unless sorted otherwise. */
export async function listGigs(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const filter = options.filter ?? {};
  // Staff see a Gig as its Draft says, so they search and sort it that way too.
  const shownDate = sql`coalesce((${gigs.draft}->>'date')::date, ${gigs.date})`;
  const shownVenue = sql`coalesce(${gigs.draft}->>'venue', ${gigs.venue})`;
  const shownCity = sql`coalesce(${gigs.draft}->>'city', ${gigs.city})`;
  if (filter.status === "attention") await attention.refresh(db, artistId);
  const where = and(
    eq(gigs.artistId, artistId),
    searchWhere(filter.q, shownVenue, shownCity),
    contentStatusWhere(gigs, "gig", filter.status),
    yearWhere(filter.year, shownDate),
    searchWhere(filter.venue, shownVenue),
  );
  const order = contentOrder(filter.sort, { date: shownDate, title: shownVenue, id: gigs.id });
  return fetchPage(options.page, () => countRows(db, gigs, where), async (limit, offset) => {
    const rows = await limited(db.select().from(gigs).where(where).orderBy(...order).$dynamic(), limit, offset);
    return rows.map((row) => {
      const shown = row.draft ?? row;
      return { id: row.id, date: shown.date, name: gigName(shown), status: shown.status, editStatus: gigEditStatus(row) };
    });
  });
}

export const gigEditStatus: (row: Pick<GigRow, "publishedAt" | "draft">) => GigEditStatus = editStatusOf;

const engine = draftEngine<GigRow, GigDraft>({
  contentType: "gig",
  table: gigs,
  kind: "gig",
  notFound: "gig-not-found",
  slugIndex: "gigs_artist_slug_unique",
  liveDraft,
  beforePublish: (tx, artistId, draft) => requirePublishable(tx, artistId, GIG_RULES, draft),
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
export const gigsArtist = contentArtist;

/** "2026-12-10-ulster-hall": a Gig's usual URL name, from its date and venue. */
export function defaultGigSlug(gig: Pick<GigDraft, "date" | "venue">) {
  return slugify(`${gig.date} ${gig.venue}`, gig.date);
}

/** The form's values, checked. The URL name is made from the date and venue when left empty. */
export function gigFieldsFromInput(input: GigDraftInput): GigDraft {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = checkFields({
    date: () => need(CHECKS.requiredDate(input.date), "date", GIG_MESSAGES),
    time: () => {
      const time = input.time.trim() || null;
      if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new WorkspaceError("gig-time-invalid", "time");
      return time;
    },
    venue: () => need(CHECKS.name(input.venue), "venue", GIG_MESSAGES),
    city: () => need(CHECKS.optionalName(input.city), "city"),
    country: () => need(CHECKS.optionalName(input.country), "country"),
    slug: () => need(CHECKS.slug(input.slug), "slug"),
    ticketUrl: () => need(CHECKS.link(input.ticketUrl), "ticketUrl"),
    status: () => {
      const status = input.status as GigStatus;
      if (!(gigStatus.enumValues as readonly string[]).includes(status)) throw new WorkspaceError("gig-status-invalid", "status");
      return status;
    },
    supportActs: () => linesOf(input.supportActs, { maxLines: 20, maxLength: 200 }, "gig-list-too-long", "supportActs"),
    setList: () => linesOf(input.setList, { maxLines: 100, maxLength: 200 }, "gig-list-too-long", "setList"),
    galleryUrl: () => optionalLink(input.galleryUrl, "gallery-link-invalid", "galleryUrl", { sitePaths: true }),
  });
  const { slug, ...rest } = fields;
  return { ...rest, slug: slug || defaultGigSlug({ date: fields.date, venue: fields.venue }) };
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

/** Live gigs that break the publish rules: shown as Needs attention (#121). */
const attention = needsAttention("gig", gigs, GIG_RULES, liveDraft);

/** Finds live items that need attention (#121): `among` (what each lacks, by id) and `refresh` (before the status filter). */
export const gigsNeedingAttention = attention;
