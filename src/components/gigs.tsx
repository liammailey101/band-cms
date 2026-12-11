import { z } from "zod";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { GIG_STATUS_LABELS, gigName, gigPlace } from "../content/gig-names";
import { gigsOnThisDay, pastGigs, pastGigYears, upcomingGigs, type SiteGig } from "../content/gigs-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { listPageNumber, Pager, pagingFields, pagingSchema, pageWindow, type PagedData } from "./paging";

/**
 * Gig Components: the upcoming gig list, next gig banner, paged gig archive
 * and On this day, which list the Artist's published Gigs, and the parts of
 * the gig Detail layout, which show the one Gig its address names.
 */

/** A Gig as a list shows it: with its address on this Site, when the Site has a gig Detail layout. */
export type ListedGig = SiteGig & { href: string | null };

function today(context: ComponentContext) {
  return isoSiteDate(context.now);
}

function listed(gigs: SiteGig[], context: ComponentContext): ListedGig[] {
  const pattern = context.detailPatterns.gig;
  return gigs.map((gig) => ({ ...gig, href: pattern ? fillUrlPattern(pattern, { slug: gig.slug, date: middayOf(gig.date) }) : null }));
}

/**
 * A Gig's tickets: a button while they are on sale, otherwise its status in
 * words. The button names the Gig for screen reader users, since a page of
 * Gigs has many.
 */
function Tickets({ gig, block }: { gig: SiteGig; block: string }) {
  if (gig.status === "on-sale" && gig.ticketUrl) {
    return (
      <a className={`bc-button ${block}__tickets`} href={gig.ticketUrl}>
        Tickets<span className="bc-visually-hidden">{` for ${gigName(gig)}, ${formatSiteDay(gig.date)}`}</span>
      </a>
    );
  }
  return <span className={`${block}__status ${block}__status--${gig.status}`}>{GIG_STATUS_LABELS[gig.status]}</span>;
}

/** One Gig in a list. `block` is the list Component's class name, so each keeps to its own class names. */
function GigItem({ gig, block, headingLevel, showTickets, showSupport }: {
  gig: ListedGig;
  block: string;
  headingLevel: 2 | 3;
  showTickets: boolean;
  showSupport: boolean;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <li className={`${block}__item`}>
      <p className={`${block}__date`}>
        <time dateTime={gig.time ? `${gig.date}T${gig.time}` : gig.date}>{formatSiteDay(gig.date, "short")}</time>
      </p>
      <Heading className={`${block}__venue`}>{gig.href ? <a href={gig.href}>{gig.venue}</a> : gig.venue}</Heading>
      {gigPlace(gig) ? <p className={`${block}__place`}>{gigPlace(gig)}</p> : null}
      {showSupport && gig.supportActs.length > 0 ? <p className={`${block}__support`}>{`With ${gig.supportActs.join(", ")}`}</p> : null}
      {showTickets ? <Tickets gig={gig} block={block} /> : null}
    </li>
  );
}

const gigUpcomingSchema = z.object({
  heading: z.string().trim().max(200),
  limit: z.number().int().min(1).max(200),
  showSupport: z.boolean(),
});
type GigUpcomingProps = z.infer<typeof gigUpcomingSchema>;

/** The upcoming gig list: the next Gigs, soonest first, each with its tickets or status. */
export function GigUpcoming({ heading, showSupport, data }: GigUpcomingProps & { data: ListedGig[] }) {
  return (
    <section className="c-gig-upcoming" aria-label={heading ? undefined : "Upcoming gigs"}>
      {heading ? <h2 className="c-gig-upcoming__heading">{heading}</h2> : null}
      {data.length === 0 ? (
        <p className="c-gig-upcoming__empty">No gigs announced yet.</p>
      ) : (
        <ul className="c-gig-upcoming__items">
          {data.map((gig) => (
            <GigItem key={gig.id} gig={gig} block="c-gig-upcoming" headingLevel={heading ? 3 : 2} showTickets showSupport={showSupport} />
          ))}
        </ul>
      )}
    </section>
  );
}

const LIST_CSS = (block: string, { tickets }: { tickets: boolean }) => `.${block} {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.${block}__heading {
  margin-block-end: var(--bc-space-3);
}
.${block}__items {
  display: grid;
  gap: var(--bc-space-2);
  padding: 0;
  list-style: none;
}
.${block}__item {
  display: grid;
  grid-template-columns: 9rem 1fr auto;
  gap: 0 var(--bc-space-2);
  align-items: baseline;
  padding-block: var(--bc-space-2);
  border-block-end: 1px solid var(--bc-color-muted-text);
}
.${block}__date {
  grid-row: span 3;
  font-weight: 700;
}
.${block}__place, .${block}__support {
  grid-column: 2;
  color: var(--bc-color-muted-text);
}
${
  tickets
    ? `.${block}__tickets, .${block}__status {
  grid-column: 3;
  grid-row: 1 / span 3;
  align-self: center;
}
.${block}__status {
  font-weight: 700;
}
`
    : ""
}@media (max-width: 40rem) {
  .${block}__item {
    grid-template-columns: 1fr;
  }
  .${block}__date, .${block}__place, .${block}__support${tickets ? `, .${block}__tickets, .${block}__status` : ""} {
    grid-column: 1;
    grid-row: auto;
    justify-self: start;
  }
}`;

const listClassNames = (block: string, name: string) => [
  { selector: `.${block}`, description: `${name}: the whole list` },
  { selector: `.${block}__heading`, description: `${name}: its heading` },
  { selector: `.${block}__items`, description: `${name}: the list of Gigs` },
  { selector: `.${block}__item`, description: `${name}: one Gig` },
  { selector: `.${block}__date`, description: `${name}: a Gig's date` },
  { selector: `.${block}__venue`, description: `${name}: its venue, linking to the Gig` },
  { selector: `.${block}__place`, description: `${name}: its city and country` },
  { selector: `.${block}__support`, description: `${name}: its support acts` },
];

export const gigUpcomingComponent = defineComponent<GigUpcomingProps, ListedGig[]>({
  type: "gig-upcoming",
  name: "Upcoming gig list",
  description: "The next Gigs, soonest first, with ticket buttons.",
  schema: gigUpcomingSchema,
  defaults: { heading: "Upcoming gigs", limit: 50, showSupport: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "limit", label: "Most Gigs to show", kind: "number", hint: "From 1 to 200." },
    { name: "showSupport", label: "Show support acts", kind: "checkbox" },
  ],
  load: async ({ limit }, context) => listed(await upcomingGigs(context.db, context.artistId, today(context), limit), context),
  classNames: [
    ...listClassNames("c-gig-upcoming", "Upcoming gig list"),
    { selector: ".c-gig-upcoming__tickets", description: "Upcoming gig list: a Gig's ticket button" },
    { selector: ".c-gig-upcoming__status", description: "Upcoming gig list: a Gig's status when not on sale (sold out, cancelled...)" },
    { selector: ".c-gig-upcoming__status--sold-out, .c-gig-upcoming__status--cancelled", description: "Upcoming gig list: one status (also --tickets-soon, --free, --postponed, --on-sale)" },
    { selector: ".c-gig-upcoming__empty", description: "Upcoming gig list: shown when no Gigs are announced" },
  ],
  css: LIST_CSS("c-gig-upcoming", { tickets: true }),
  render: GigUpcoming,
});

const gigNextSchema = z.object({ heading: z.string().trim().max(200) });
type GigNextProps = z.infer<typeof gigNextSchema>;

/** The next gig banner: the very next Gig, with its tickets. Shows nothing when none is announced. */
export function GigNext({ heading, data }: GigNextProps & { data: ListedGig | null }) {
  if (!data) return null;
  return (
    <section className="c-gig-next" aria-label={heading || "Next gig"}>
      {heading ? <p className="c-gig-next__heading">{heading}</p> : null}
      <p className="c-gig-next__date">
        <time dateTime={data.time ? `${data.date}T${data.time}` : data.date}>{formatSiteDay(data.date)}</time>
        {data.time ? `, ${data.time}` : ""}
      </p>
      <p className="c-gig-next__venue">{data.href ? <a href={data.href}>{gigName(data)}</a> : gigName(data)}</p>
      <Tickets gig={data} block="c-gig-next" />
    </section>
  );
}

export const gigNextComponent = defineComponent<GigNextProps, ListedGig | null>({
  type: "gig-next",
  name: "Next gig banner",
  description: "The very next Gig going ahead (not cancelled or postponed), with its ticket button.",
  schema: gigNextSchema,
  defaults: { heading: "Next gig" },
  fields: [{ name: "heading", label: "Label", kind: "text", hint: "Optional, such as Next gig." }],
  load: async (_, context) => listed(await upcomingGigs(context.db, context.artistId, today(context), 1, { goingAhead: true }), context)[0] ?? null,
  classNames: [
    { selector: ".c-gig-next", description: "Next gig banner: the whole banner" },
    { selector: ".c-gig-next__heading", description: "Next gig banner: its label" },
    { selector: ".c-gig-next__date", description: "Next gig banner: the date and time" },
    { selector: ".c-gig-next__venue", description: "Next gig banner: the venue and city, linking to the Gig" },
    { selector: ".c-gig-next__tickets", description: "Next gig banner: the ticket button" },
    { selector: ".c-gig-next__status", description: "Next gig banner: the status when not on sale" },
    { selector: ".c-gig-next__status--sold-out", description: "Next gig banner: one status (also --tickets-soon, --free, --on-sale)" },
  ],
  css: `.c-gig-next {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-1) var(--bc-space-3);
  padding: var(--bc-space-3);
  background: var(--bc-color-surface);
}
.c-gig-next__heading {
  font-weight: 700;
  text-transform: uppercase;
}
.c-gig-next__status {
  font-weight: 700;
}`,
  render: GigNext,
});

const gigArchiveSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(5).max(100),
  showFilters: z.boolean(),
  ...pagingSchema,
  // The filters' own query names, so a page number can't be read as a year or venue.
  pageParam: pagingSchema.pageParam.refine((name) => name !== "year" && name !== "venue", "The filters use year and venue"),
});
type GigArchiveProps = z.infer<typeof gigArchiveSchema>;
type GigArchiveData = PagedData & {
  gigs: ListedGig[];
  total: number;
  years: number[];
  filter: { year: number | null; venue: string };
  basePath: string;
  /** The filters as a query string, kept on page links. */
  query: string;
};

/** Reads the archive's filters from the address: `?year=1979&venue=ulster`. Anything else is ignored. */
export function archiveFilterFrom(query: URLSearchParams) {
  const year = /^\d{4}$/.test(query.get("year") ?? "") ? Number(query.get("year")) : null;
  const venue = (query.get("venue") ?? "").trim().slice(0, 100);
  const kept = new URLSearchParams();
  if (year) kept.set("year", String(year));
  if (venue) kept.set("venue", venue);
  return { year, venue, query: kept.toString() };
}

/** The paged gig archive: every past Gig, newest first, a page at a time, with year and venue filters for visitors. */
export function GigArchive({ heading, showFilters, pageParam, anchor, data }: GigArchiveProps & { data: GigArchiveData }) {
  const { filter, paging } = data;
  const filtered = filter.year !== null || filter.venue !== "";
  const jump = anchor ? `#${anchor}` : "";
  return (
    <section className="c-gig-archive" aria-label={heading ? undefined : "Gig archive"} id={anchor || undefined}>
      {heading ? <h2 className="c-gig-archive__heading">{heading}</h2> : null}
      {showFilters ? (
        <form className="c-gig-archive__filters" method="get" action={`${data.basePath}${jump}`} role="search" aria-label="Filter the gig archive">
          <label>
            Year
            <select name="year" defaultValue={filter.year ? String(filter.year) : ""}>
              <option value="">All years</option>
              {(filter.year && !data.years.includes(filter.year) ? [filter.year, ...data.years] : data.years).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <label>
            Venue
            <input type="search" name="venue" defaultValue={filter.venue} maxLength={100} />
          </label>
          <button type="submit" className="bc-button">
            Show gigs
          </button>
          {filtered ? <a href={`${data.basePath}${jump}`}>Show all gigs</a> : null}
        </form>
      ) : null}
      <p className="c-gig-archive__count">
        {data.total === 1 ? "1 gig" : `${data.total.toLocaleString("en-GB")} gigs`}
        {paging.pageCount > 1 ? `, page ${paging.pageNumber} of ${paging.pageCount}` : ""}
      </p>
      {data.gigs.length > 0 ? (
        <ul className="c-gig-archive__items">
          {data.gigs.map((gig) => (
            <GigItem key={gig.id} gig={gig} block="c-gig-archive" headingLevel={heading ? 3 : 2} showTickets={false} showSupport />
          ))}
        </ul>
      ) : null}
      <Pager
        basePath={data.basePath}
        pageNumber={paging.pageNumber}
        pageCount={paging.pageCount}
        label={heading ? `${heading}: pages` : "Gig archive pages"}
        query={data.query}
        param={pageParam}
        anchor={anchor}
      />
    </section>
  );
}

export const gigArchiveComponent = defineComponent<GigArchiveProps, GigArchiveData>({
  type: "gig-archive",
  name: "Paged gig archive",
  description: "Every past Gig, newest first, a page at a time, with year and venue filters.",
  schema: gigArchiveSchema,
  defaults: { heading: "", pageSize: 25, showFilters: true, pageParam: "", anchor: "" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as Gig archive." },
    { name: "pageSize", label: "Gigs per page", kind: "number", hint: "From 5 to 100." },
    { name: "showFilters", label: "Let visitors filter by year and venue", kind: "checkbox" },
    ...pagingFields,
  ],
  async load({ pageSize, showFilters, pageParam }, context) {
    const filter = showFilters ? archiveFilterFrom(context.query) : { year: null, venue: "", query: "" };
    const pageNumber = listPageNumber(context, pageParam);
    const { offset, limit } = pageWindow(0, pageSize, pageNumber);
    const [found, years] = await Promise.all([
      pastGigs(context.db, context.artistId, today(context), { year: filter.year ?? undefined, venue: filter.venue || undefined, limit, offset }),
      showFilters ? pastGigYears(context.db, context.artistId, today(context)) : Promise.resolve([]),
    ]);
    const { pageCount } = pageWindow(found.total, pageSize, pageNumber);
    return {
      gigs: listed(found.gigs, context),
      total: found.total,
      years,
      filter: { year: filter.year, venue: filter.venue },
      basePath: context.basePath,
      query: filter.query,
      paging: { pageNumber, pageCount, ...(pageParam ? { param: pageParam } : {}) },
    };
  },
  classNames: [
    ...listClassNames("c-gig-archive", "Paged gig archive"),
    { selector: ".c-gig-archive__filters", description: "Paged gig archive: the year and venue filters" },
    { selector: ".c-gig-archive__count", description: "Paged gig archive: how many Gigs match, and which page" },
  ],
  css: `${LIST_CSS("c-gig-archive", { tickets: false })}
.c-gig-archive__item {
  grid-template-columns: 9rem 1fr;
}
.c-gig-archive__filters {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--bc-space-2);
  margin-block-end: var(--bc-space-3);
}
.c-gig-archive__filters label {
  display: grid;
  gap: var(--bc-space-1);
}
.c-gig-archive__filters :is(select, input) {
  min-height: 2.75rem;
  padding-inline: var(--bc-space-1);
  font: inherit;
}
.c-gig-archive__count {
  margin-block-end: var(--bc-space-2);
  color: var(--bc-color-muted-text);
}`,
  render: GigArchive,
});

const gigOnThisDaySchema = z.object({ heading: z.string().trim().max(200), limit: z.number().int().min(1).max(20) });
type GigOnThisDayProps = z.infer<typeof gigOnThisDaySchema>;
type GigOnThisDayData = { gigs: ListedGig[]; thisYear: number };

/** On this day: Gigs played on today's date in earlier years. Shows nothing on days with none. */
export function GigOnThisDay({ heading, data }: GigOnThisDayProps & { data: GigOnThisDayData }) {
  if (data.gigs.length === 0) return null;
  return (
    <section className="c-gig-on-this-day" aria-label={heading || "On this day"}>
      {heading ? <h2 className="c-gig-on-this-day__heading">{heading}</h2> : null}
      <ul className="c-gig-on-this-day__items">
        {data.gigs.map((gig) => {
          const yearsAgo = data.thisYear - Number(gig.date.slice(0, 4));
          return (
            <li key={gig.id} className="c-gig-on-this-day__item">
              <time dateTime={gig.date} className="c-gig-on-this-day__date">
                {formatSiteDay(gig.date)}
              </time>
              {` (${yearsAgo === 1 ? "1 year ago" : `${yearsAgo} years ago`}): `}
              {gig.href ? <a href={gig.href}>{gigName(gig)}</a> : gigName(gig)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const gigOnThisDayComponent = defineComponent<GigOnThisDayProps, GigOnThisDayData>({
  type: "gig-on-this-day",
  name: "On this day",
  description: "Gigs played on today's date in earlier years.",
  schema: gigOnThisDaySchema,
  defaults: { heading: "On this day", limit: 5 },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "limit", label: "Most Gigs to show", kind: "number", hint: "From 1 to 20." },
  ],
  async load({ limit }, context) {
    const day = today(context);
    return { gigs: listed(await gigsOnThisDay(context.db, context.artistId, day, limit), context), thisYear: Number(day.slice(0, 4)) };
  },
  classNames: [
    { selector: ".c-gig-on-this-day", description: "On this day: the whole block" },
    { selector: ".c-gig-on-this-day__heading", description: "On this day: its heading" },
    { selector: ".c-gig-on-this-day__items", description: "On this day: the list of Gigs" },
    { selector: ".c-gig-on-this-day__item", description: "On this day: one Gig" },
    { selector: ".c-gig-on-this-day__date", description: "On this day: a Gig's date" },
  ],
  css: `.c-gig-on-this-day {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-gig-on-this-day__heading {
  margin-block-end: var(--bc-space-2);
}
.c-gig-on-this-day__items {
  display: grid;
  gap: var(--bc-space-1);
  padding: 0;
  list-style: none;
}
.c-gig-on-this-day__date {
  font-weight: 700;
}`,
  render: GigOnThisDay,
});

/** The Gig a gig Detail layout is showing, if any. */
function shownGig(context: ComponentContext) {
  return context.detail?.type === "gig" ? context.detail.gig : null;
}

const gigHeaderSchema = z.object({ showTickets: z.boolean() });
type GigHeaderProps = z.infer<typeof gigHeaderSchema>;

/** The Gig's venue as the Page's main heading, with its date, time, place and tickets. */
export function GigHeader({ showTickets, data }: GigHeaderProps & { data: SiteGig | null }) {
  if (!data) return null;
  return (
    <header className="c-gig-header">
      <h1>{data.venue}</h1>
      <p className="c-gig-header__date">
        <time dateTime={data.time ? `${data.date}T${data.time}` : data.date}>{formatSiteDay(data.date)}</time>
        {data.time ? `, ${data.time}` : ""}
      </p>
      {gigPlace(data) ? <p className="c-gig-header__place">{gigPlace(data)}</p> : null}
      {showTickets ? <Tickets gig={data} block="c-gig-header" /> : null}
    </header>
  );
}

export const gigHeaderComponent = defineComponent<GigHeaderProps, SiteGig | null>({
  type: "gig-header",
  name: "Gig: venue and date",
  description: "The Gig's venue, date, place and tickets.",
  detailOf: "gig",
  schema: gigHeaderSchema,
  defaults: { showTickets: true },
  fields: [{ name: "showTickets", label: "Show tickets or status", kind: "checkbox" }],
  load: async (_, context) => shownGig(context),
  classNames: [
    { selector: ".c-gig-header", description: "Gig venue and date (Detail layout): the whole header" },
    { selector: ".c-gig-header h1", description: "Gig venue and date: the venue" },
    { selector: ".c-gig-header__date", description: "Gig venue and date: the date and time" },
    { selector: ".c-gig-header__place", description: "Gig venue and date: the city and country" },
    { selector: ".c-gig-header__tickets", description: "Gig venue and date: the ticket button" },
    { selector: ".c-gig-header__status", description: "Gig venue and date: the status when not on sale" },
    { selector: ".c-gig-header__status--sold-out, .c-gig-header__status--cancelled", description: "Gig venue and date: one status (also --tickets-soon, --free, --postponed, --on-sale)" },
  ],
  css: `.c-gig-header {
  max-width: 70ch;
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-gig-header__date {
  margin-block-start: var(--bc-space-1);
  font-weight: 700;
}
.c-gig-header__place {
  color: var(--bc-color-muted-text);
  margin-block-end: var(--bc-space-2);
}
.c-gig-header__status {
  font-weight: 700;
}`,
  render: GigHeader,
});

const gigSupportSchema = z.object({ heading: z.string().trim().max(200) });
type GigSupportProps = z.infer<typeof gigSupportSchema>;

/** The Gig's support acts. Shows nothing when it has none. */
export function GigSupport({ heading, data }: GigSupportProps & { data: SiteGig | null }) {
  if (!data || data.supportActs.length === 0) return null;
  return (
    <section className="c-gig-support" aria-label={heading || "Support"}>
      {heading ? <h2>{heading}</h2> : null}
      <ul>
        {data.supportActs.map((act, i) => (
          <li key={i}>{act}</li>
        ))}
      </ul>
    </section>
  );
}

export const gigSupportComponent = defineComponent<GigSupportProps, SiteGig | null>({
  type: "gig-support",
  name: "Gig: support acts",
  description: "Who else is on the bill.",
  detailOf: "gig",
  schema: gigSupportSchema,
  defaults: { heading: "Support" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }],
  load: async (_, context) => shownGig(context),
  classNames: [
    { selector: ".c-gig-support", description: "Gig support acts (Detail layout): the whole block" },
    { selector: ".c-gig-support h2", description: "Gig support acts: its heading" },
    { selector: ".c-gig-support ul", description: "Gig support acts: the list of acts" },
  ],
  css: `.c-gig-support {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-gig-support h2 {
  margin-block-end: var(--bc-space-1);
}`,
  render: GigSupport,
});

const gigSetListSchema = z.object({ heading: z.string().trim().max(200) });
type GigSetListProps = z.infer<typeof gigSetListSchema>;

/** The Gig's set list, numbered in the order played. Shows nothing when it has none. */
export function GigSetList({ heading, data }: GigSetListProps & { data: SiteGig | null }) {
  if (!data || data.setList.length === 0) return null;
  return (
    <section className="c-gig-setlist" aria-label={heading || "Set list"}>
      {heading ? <h2>{heading}</h2> : null}
      <ol>
        {data.setList.map((song, i) => (
          <li key={i}>{song}</li>
        ))}
      </ol>
    </section>
  );
}

export const gigSetListComponent = defineComponent<GigSetListProps, SiteGig | null>({
  type: "gig-setlist",
  name: "Gig: set list",
  description: "The songs played, in order.",
  detailOf: "gig",
  schema: gigSetListSchema,
  defaults: { heading: "Set list" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }],
  load: async (_, context) => shownGig(context),
  classNames: [
    { selector: ".c-gig-setlist", description: "Gig set list (Detail layout): the whole block" },
    { selector: ".c-gig-setlist h2", description: "Gig set list: its heading" },
    { selector: ".c-gig-setlist ol", description: "Gig set list: the numbered songs" },
  ],
  css: `.c-gig-setlist {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-gig-setlist h2 {
  margin-block-end: var(--bc-space-1);
}
.c-gig-setlist ol {
  padding-inline-start: var(--bc-space-4);
}`,
  render: GigSetList,
});

const gigGallerySchema = z.object({ label: z.string().trim().max(100) });
type GigGalleryProps = z.infer<typeof gigGallerySchema>;

/** A link to the Gig's photos. Shows nothing when it has none. */
export function GigGallery({ label, data }: GigGalleryProps & { data: SiteGig | null }) {
  if (!data?.galleryUrl) return null;
  return (
    <p className="c-gig-gallery">
      <a href={data.galleryUrl} className="bc-button">
        {label || "Photos from this gig"}
      </a>
    </p>
  );
}

export const gigGalleryComponent = defineComponent<GigGalleryProps, SiteGig | null>({
  type: "gig-gallery",
  name: "Gig: photo gallery link",
  description: "A link to the Gig's photos, if it has one.",
  detailOf: "gig",
  schema: gigGallerySchema,
  defaults: { label: "Photos from this gig" },
  fields: [{ name: "label", label: "Link text", kind: "text" }],
  load: async (_, context) => shownGig(context),
  classNames: [{ selector: ".c-gig-gallery", description: "Gig photo gallery link (Detail layout): the link's paragraph" }],
  css: `.c-gig-gallery {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}`,
  render: GigGallery,
});
