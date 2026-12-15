import { z } from "zod";
import { artistNameOf } from "../content/artist-profile";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { GIG_STATUS_LABELS, gigName, gigPlace, gigStart } from "../content/gig-names";
import { gigsOnThisDay, pastGigs, pastGigYears, upcomingGigs, upcomingGigsPage, type SiteGig } from "../content/gigs-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ComponentContext, SettingsField } from "./definition";
import { defineComponent } from "./definition";
import { listPageNumber, listPagingParts, listShowingFields, listShowingSchema, LIST_SHOWING_DEFAULTS, pagingFields, pagingSchema, pageWindow, type PagedData } from "./paging";
import { moreLinkSchema } from "./site-links";
import { clickPing } from "../analytics/actions";
import { gigEvent } from "../content/gig-structured-data";
import { jsonLdScript } from "../content/json-ld";
import { sampleGigs, showSamples } from "../content/sample-content";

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
      <a className={`bc-button ${block}__tickets`} href={gig.ticketUrl} ping={clickPing("ticket-click")}>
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
        <time dateTime={gigStart(gig)}>{formatSiteDay(gig.date, "short")}</time>
      </p>
      <Heading className={`${block}__venue`}>{gig.href ? <a href={gig.href}>{gig.venue}</a> : gig.venue}</Heading>
      {gigPlace(gig) ? <p className={`${block}__place`}>{gigPlace(gig)}</p> : null}
      {showSupport && gig.supportActs.length > 0 ? <p className={`${block}__support`}>{`With ${gig.supportActs.join(", ")}`}</p> : null}
      {showTickets ? <Tickets gig={gig} block={block} /> : null}
    </li>
  );
}

/**
 * One Gig on one line: "1 Jan 2027 — Ulster Hall, Belfast, UK", its status in
 * brackets, and a plain Tickets link while on sale. Narrow lists put the date
 * on a line of its own.
 */
function GigLine({ gig, block, showTickets }: { gig: ListedGig; block: string; showTickets: boolean }) {
  const where = [gig.venue, gig.city, gig.country].filter(Boolean).join(", ");
  const onSale = showTickets && gig.status === "on-sale" && gig.ticketUrl;
  return (
    <li className={`${block}__item`}>
      <p className={`${block}__line`}>
        <time dateTime={gigStart(gig)} className={`${block}__date`}>{formatSiteDay(gig.date, "compact")}</time>
        <span className={`${block}__dash`} aria-hidden="true">{" — "}</span>
        <span className={`${block}__where`}>{gig.href ? <a href={gig.href}>{where}</a> : where}</span>
        {gig.status !== "on-sale" ? (
          <span className={`${block}__status ${block}__status--${gig.status}`}>{` (${GIG_STATUS_LABELS[gig.status].toLowerCase()})`}</span>
        ) : null}
      </p>
      {onSale ? (
        <a className={`${block}__tickets`} href={gig.ticketUrl!} ping={clickPing("ticket-click")}>
          Tickets<span className="bc-visually-hidden">{` for ${gigName(gig)}, ${formatSiteDay(gig.date)}`}</span>
        </a>
      ) : null}
    </li>
  );
}

const gigLayoutSchema = z.enum(["stacked", "line", "table"]).default("stacked");
const GIG_LAYOUT_FIELD: SettingsField = {
  name: "layout",
  label: "Layout",
  kind: "select",
  options: [
    { value: "stacked", label: "Date, venue and place stacked" },
    { value: "line", label: "One line each (date — venue, city, country)" },
    { value: "table", label: "A table: date, venue, place and tickets in columns" },
  ],
};

/** The Gigs as JSON-LD (src/content/gig-structured-data.ts), for search engines. */
function GigEvents({ gigs, artistName }: { gigs: SiteGig[]; artistName: string }) {
  if (gigs.length === 0) return null;
  const events = gigs.map((gig) => gigEvent(gig, artistName));
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(events.length === 1 ? events[0] : events) }} />;
}

/**
 * The Gigs as a table: a column each for date, venue, place and (where shown)
 * tickets, headed by `th scope="col"`, each row headed by its date. A Gig not
 * going ahead says so in words beside its venue.
 */
function GigTable({ gigs: shown, block, caption, showTickets }: { gigs: ListedGig[]; block: string; caption: string; showTickets: boolean }) {
  return (
    <table className={`${block}__table`}>
      <caption className="bc-visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Venue</th>
          <th scope="col">Place</th>
          {showTickets ? <th scope="col">Tickets</th> : null}
        </tr>
      </thead>
      <tbody>
        {shown.map((gig) => (
          <tr key={gig.id} className={`${block}__item`}>
            <th scope="row" className={`${block}__date`}>
              <time dateTime={gigStart(gig)}>{formatSiteDay(gig.date, "short")}</time>
            </th>
            <td className={`${block}__venue`}>
              {gig.href ? <a href={gig.href}>{gig.venue}</a> : gig.venue}
              {!showTickets && (gig.status === "cancelled" || gig.status === "postponed") ? (
                <span className={`${block}__status ${block}__status--${gig.status}`}>{` (${GIG_STATUS_LABELS[gig.status].toLowerCase()})`}</span>
              ) : null}
            </td>
            <td className={`${block}__place`}>{gigPlace(gig)}</td>
            {showTickets ? (
              <td>
                <Tickets gig={gig} block={block} />
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A list's Gigs in its chosen layout; `block` is the list Component's class name, `caption` names a table's Gigs. */
function GigRows({ gigs: shown, block, layout, headingLevel, showTickets, showSupport, caption }: {
  gigs: ListedGig[];
  block: string;
  layout: z.infer<typeof gigLayoutSchema>;
  headingLevel: 2 | 3;
  showTickets: boolean;
  showSupport: boolean;
  caption: string;
}) {
  if (layout === "table") return <GigTable gigs={shown} block={block} caption={caption} showTickets={showTickets} />;
  return (
    <ul className={`${block}__items ${block}__items--${layout}`}>
      {shown.map((gig) =>
        layout === "line" ? (
          <GigLine key={gig.id} gig={gig} block={block} showTickets={showTickets} />
        ) : (
          <GigItem key={gig.id} gig={gig} block={block} headingLevel={headingLevel} showTickets={showTickets} showSupport={showSupport} />
        ),
      )}
    </ul>
  );
}

const gigUpcomingSchema = z.object({
  heading: z.string().trim().max(200),
  limit: z.number().int().min(1).max(200),
  showSupport: z.boolean(),
  paged: z.boolean().default(false),
  ...pagingSchema,
  moreLink: moreLinkSchema.default(""),
  moreLabel: z.string().trim().max(60).default(""),
  /** Start after the next Gig, when a Next gig banner above already shows it. */
  leaveOutNext: z.boolean().default(false),
  layout: gigLayoutSchema,
  ...listShowingSchema,
  // Paged upcoming lists showed their page count before it was a setting.
  showSummary: z.boolean().default(true),
});
type GigUpcomingProps = z.infer<typeof gigUpcomingSchema>;
/** The Gigs to show; with paging when the list is set to page. */
type GigUpcomingData = { gigs: ListedGig[]; basePath: string; total?: number; artistName?: string } & Partial<PagedData>;

/** The upcoming gig list: the next Gigs, soonest first, each with its tickets or status; a page at a time when set to, with a link to all Gigs. */
export function GigUpcoming({ heading, showSupport, pageParam, anchor, moreLink, moreLabel, layout, emptyText, hideWhenEmpty, data, ...showing }: GigUpcomingProps & { data: GigUpcomingData }) {
  const { gigs: shown, paging } = data;
  if (shown.length === 0 && hideWhenEmpty) return null;
  const parts = paging
    ? listPagingParts(showing, {
        basePath: data.basePath,
        pageNumber: paging.pageNumber,
        pageCount: paging.pageCount,
        label: heading ? `${heading}: pages` : "Upcoming gig pages",
        param: pageParam,
        anchor,
        total: data.total ?? 0,
        items: "gigs",
      })
    : { above: null, below: null };
  return (
    <section className="c-gig-upcoming" aria-label={heading ? undefined : "Upcoming gigs"} id={anchor || undefined}>
      {heading ? <h2 className="c-gig-upcoming__heading">{heading}</h2> : null}
      {parts.above}
      {shown.length === 0 ? (
        <p className="c-gig-upcoming__empty">{emptyText || "No gigs announced yet."}</p>
      ) : (
        <GigRows gigs={shown} block="c-gig-upcoming" layout={layout} headingLevel={heading ? 3 : 2} showTickets showSupport={showSupport} caption={heading || "Upcoming gigs"} />
      )}
      <GigEvents gigs={shown} artistName={data.artistName ?? ""} />
      {parts.below}
      {moreLink ? (
        <p className="c-gig-upcoming__more">
          <a href={moreLink}>
            {moreLabel || "All gigs"}
            <span aria-hidden="true"> →</span>
          </a>
        </p>
      ) : null}
    </section>
  );
}

/** The table layout's CSS for the list Component `block`. */
const TABLE_CSS = (block: string) => `.${block}__table {
  width: 100%;
  border-collapse: collapse;
}
.${block}__table th, .${block}__table td {
  padding: var(--bc-space-1) var(--bc-space-2) var(--bc-space-1) 0;
  text-align: start;
  vertical-align: baseline;
}
/* Its rows carry __item, so they keep their table-row display over the stacked list's grid. */
.${block}__table tbody tr {
  display: table-row;
  border-block-end: 1px solid var(--bc-color-muted-text);
}`;

/** The one-line layout's CSS for the list Component `block`. */
const LINE_CSS = (block: string) => `.${block}__items--line {
  container-type: inline-size;
}
.${block}__items--line .${block}__item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--bc-space-2);
}
.${block}__line {
  min-width: 0;
  margin: 0;
}
.${block}__items--line .${block}__date {
  font-weight: inherit;
}
.${block}__where {
  font-weight: 700;
}
.${block}__items--line .${block}__tickets {
  flex-shrink: 0;
}
@container (max-width: 36rem) {
  .${block}__items--line .${block}__date {
    display: block;
  }
  .${block}__dash {
    display: none;
  }
}`;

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

const lineClassNames = (block: string, name: string) => [
  { selector: `.${block}__items--stacked, .${block}__items--line`, description: `${name}: the list in its chosen layout` },
  { selector: `.${block}__table`, description: `${name}, table layout: the table (each row a .${block}__item, its date the row's th)` },
  { selector: `.${block}__line`, description: `${name}, one-line layout: a Gig's date, place and status (status in .${block}__status)` },
  { selector: `.${block}__dash`, description: `${name}, one-line layout: the dash after the date (hidden in narrow lists)` },
  { selector: `.${block}__where`, description: `${name}, one-line layout: venue, city and country` },
];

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

export const gigUpcomingComponent = defineComponent<GigUpcomingProps, GigUpcomingData>({
  type: "gig-upcoming",
  name: "Upcoming gig list",
  description: "The next Gigs, soonest first, with ticket buttons.",
  schema: gigUpcomingSchema,
  defaults: {
    heading: "Upcoming gigs",
    limit: 50,
    showSupport: true,
    paged: false,
    pageParam: "",
    anchor: "",
    moreLink: "",
    moreLabel: "",
    leaveOutNext: false,
    layout: "stacked",
    ...LIST_SHOWING_DEFAULTS,
    showSummary: true,
  },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "limit", label: "Most Gigs to show", kind: "number", hint: "From 1 to 200; a page's worth when paged." },
    GIG_LAYOUT_FIELD,
    { name: "showSupport", label: "Show support acts", kind: "checkbox", hint: "Stacked layout only." },
    { name: "leaveOutNext", label: "Leave out the next Gig", kind: "checkbox", hint: "When a Next gig banner above shows it already. Not with paging." },
    { name: "paged", label: "Show every upcoming Gig, a page at a time", kind: "checkbox" },
    ...pagingFields,
    ...listShowingFields("gigs"),
    { name: "moreLink", label: "Link to all Gigs", kind: "text", hint: "Optional: the gigs Page's address, such as /tour-dates." },
    { name: "moreLabel", label: "That link's words", kind: "text", hint: "Such as All tour dates." },
  ],
  async load({ limit, paged, pageParam, leaveOutNext }, context) {
    const day = today(context);
    const skip = leaveOutNext ? 1 : 0;
    const artistName = await artistNameOf(context.db, context.artistId);
    if (!paged) {
      const found = (await upcomingGigs(context.db, context.artistId, day, limit + skip)).slice(skip);
      const shown = (await showSamples(context, "gig", found.length)) ? sampleGigs(limit + skip, context.now).slice(skip) : found;
      return { gigs: listed(shown, context), basePath: context.basePath, artistName };
    }
    const pageNumber = listPageNumber(context, pageParam);
    const page = await upcomingGigsPage(context.db, context.artistId, day, pageWindow(0, limit, pageNumber));
    const samples = (await showSamples(context, "gig", page.total)) ? sampleGigs(limit, context.now) : null;
    const found = samples ? { gigs: samples, total: samples.length } : page;
    const { pageCount } = pageWindow(found.total, limit, pageNumber);
    return {
      gigs: listed(found.gigs, context),
      basePath: context.basePath,
      total: found.total,
      artistName,
      paging: { pageNumber, pageCount, ...(pageParam ? { param: pageParam } : {}) },
    };
  },
  classNames: [
    ...listClassNames("c-gig-upcoming", "Upcoming gig list"),
    { selector: ".c-gig-upcoming__more", description: "Upcoming gig list: the link to all Gigs, after the list" },
    ...lineClassNames("c-gig-upcoming", "Upcoming gig list"),
    { selector: ".c-gig-upcoming__tickets", description: "Upcoming gig list: a Gig's ticket button" },
    { selector: ".c-gig-upcoming__status", description: "Upcoming gig list: a Gig's status when not on sale (sold out, cancelled...)" },
    { selector: ".c-gig-upcoming__status--sold-out, .c-gig-upcoming__status--cancelled", description: "Upcoming gig list: one status (also --tickets-soon, --free, --postponed, --on-sale)" },
    { selector: ".c-gig-upcoming__empty", description: "Upcoming gig list: shown when no Gigs are announced" },
  ],
  css: `${LIST_CSS("c-gig-upcoming", { tickets: true })}
${LINE_CSS("c-gig-upcoming")}
${TABLE_CSS("c-gig-upcoming")}
.c-gig-upcoming__more {
  text-align: end;
}`,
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
        <time dateTime={gigStart(data)}>{formatSiteDay(data.date)}</time>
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
  async load(_, context) {
    const found = await upcomingGigs(context.db, context.artistId, today(context), 1, { goingAhead: true });
    return listed((await showSamples(context, "gig", found.length)) ? sampleGigs(1, context.now) : found, context)[0] ?? null;
  },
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
  layout: gigLayoutSchema,
  ...listShowingSchema,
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
export function GigArchive({ heading, showFilters, pageParam, anchor, layout, emptyText, hideWhenEmpty, data, ...showing }: GigArchiveProps & { data: GigArchiveData }) {
  const { filter, paging } = data;
  const filtered = filter.year !== null || filter.venue !== "";
  if (data.total === 0 && !filtered && hideWhenEmpty) return null;
  const jump = anchor ? `#${anchor}` : "";
  const parts = listPagingParts(showing, {
    basePath: data.basePath,
    pageNumber: paging.pageNumber,
    pageCount: paging.pageCount,
    label: heading ? `${heading}: pages` : "Gig archive pages",
    query: data.query,
    param: pageParam,
    anchor,
    total: data.total,
    items: "gigs",
  });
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
      {/* The archive's own count, unless set to show the page count instead. */}
      {showing.showSummary ? null : (
        <p className="c-gig-archive__count">
          {data.total === 1 ? "1 gig" : `${data.total.toLocaleString("en-GB")} gigs`}
          {paging.pageCount > 1 ? `, page ${paging.pageNumber} of ${paging.pageCount}` : ""}
        </p>
      )}
      {parts.above}
      {data.gigs.length > 0 ? (
        <GigRows gigs={data.gigs} block="c-gig-archive" layout={layout} headingLevel={heading ? 3 : 2} showTickets={false} showSupport caption={heading || "Past gigs"} />
      ) : emptyText ? (
        <p className="c-gig-archive__empty">{emptyText}</p>
      ) : null}
      {parts.below}
    </section>
  );
}

export const gigArchiveComponent = defineComponent<GigArchiveProps, GigArchiveData>({
  type: "gig-archive",
  name: "Paged gig archive",
  description: "Every past Gig, newest first, a page at a time, with year and venue filters.",
  schema: gigArchiveSchema,
  defaults: { heading: "", pageSize: 25, showFilters: true, pageParam: "", anchor: "", layout: "stacked", ...LIST_SHOWING_DEFAULTS },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as Gig archive." },
    { name: "pageSize", label: "Gigs per page", kind: "number", hint: "From 5 to 100." },
    GIG_LAYOUT_FIELD,
    { name: "showFilters", label: "Let visitors filter by year and venue", kind: "checkbox" },
    ...pagingFields,
    ...listShowingFields("gigs"),
  ],
  async load({ pageSize, showFilters, pageParam }, context) {
    const filter = showFilters ? archiveFilterFrom(context.query) : { year: null, venue: "", query: "" };
    const pageNumber = listPageNumber(context, pageParam);
    const { offset, limit } = pageWindow(0, pageSize, pageNumber);
    const [past, years] = await Promise.all([
      pastGigs(context.db, context.artistId, today(context), { year: filter.year ?? undefined, venue: filter.venue || undefined, limit, offset }),
      showFilters ? pastGigYears(context.db, context.artistId, today(context)) : Promise.resolve([]),
    ]);
    const samples = (await showSamples(context, "gig", past.total)) ? sampleGigs(pageSize, context.now, "past") : null;
    const found = samples ? { gigs: samples, total: samples.length } : past;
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
    { selector: ".c-gig-archive__count", description: "Paged gig archive: how many Gigs match, and which page (unless set to show the page count)" },
    ...lineClassNames("c-gig-archive", "Paged gig archive"),
    { selector: ".c-gig-archive__status", description: "Paged gig archive, one-line layout: a Gig's status when it wasn't played as planned (cancelled, postponed...)" },
    { selector: ".c-gig-archive__empty", description: "Paged gig archive: the words shown when there are no past Gigs" },
  ],
  css: `${LIST_CSS("c-gig-archive", { tickets: false })}
${LINE_CSS("c-gig-archive")}
${TABLE_CSS("c-gig-archive")}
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

const gigOnThisDaySchema = z.object({
  heading: z.string().trim().max(200),
  limit: z.number().int().min(1).max(50),
  layout: z.enum(["dates", "years"]).default("dates"),
});
type GigOnThisDayProps = z.infer<typeof gigOnThisDaySchema>;
type GigOnThisDayData = { gigs: ListedGig[]; thisYear: number; artistName: string };

const yearsAgoText = (years: number) => (years === 1 ? "1 year ago" : `${years} years ago`);

/** On this day: Gigs played on today's date in earlier years. Shows nothing on days with none. */
export function GigOnThisDay({ heading, layout, data }: GigOnThisDayProps & { data: GigOnThisDayData }) {
  if (data.gigs.length === 0) return null;
  if (layout === "years") return <GigOnThisDayByYear heading={heading} data={data} />;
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
              {` (${yearsAgoText(yearsAgo)}): `}
              {gig.href ? <a href={gig.href}>{gigName(gig)}</a> : gigName(gig)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** On this day by year: "1979  47 years ago today — The Undertones played Ulster Hall, Belfast". */
function GigOnThisDayByYear({ heading, data }: { heading: string; data: GigOnThisDayData }) {
  return (
    <section className="c-gig-on-this-day c-gig-on-this-day--years" aria-label={heading || "On this day"}>
      {heading ? <h2 className="c-gig-on-this-day__heading">{heading}</h2> : null}
      <ul className="c-gig-on-this-day__items">
        {data.gigs.map((gig) => {
          const year = Number(gig.date.slice(0, 4));
          const what = data.artistName ? `${data.artistName} played ${gigName(gig)}` : `Played ${gigName(gig)}`;
          return (
            <li key={gig.id} className="c-gig-on-this-day__item">
              <span className="c-gig-on-this-day__year">{year}</span>{" "}
              <span className="c-gig-on-this-day__ago">
                {`${yearsAgoText(data.thisYear - year)} today — `}
                <span className="c-gig-on-this-day__what">{gig.href ? <a href={gig.href}>{what}</a> : what}</span>
              </span>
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
  defaults: { heading: "On this day", limit: 5, layout: "dates" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "limit", label: "Most Gigs to show", kind: "number", hint: "From 1 to 50." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "dates", label: "Full date: Monday 10 December 1979 (47 years ago): Ulster Hall, Belfast" },
        { value: "years", label: "Year first: 1979, 47 years ago today — the Artist played Ulster Hall, Belfast" },
      ],
    },
  ],
  async load({ limit }, context) {
    const day = today(context);
    const [onThisDay, artistName] = await Promise.all([gigsOnThisDay(context.db, context.artistId, day, limit), artistNameOf(context.db, context.artistId)]);
    const found = (await showSamples(context, "gig", onThisDay.length)) ? sampleGigs(limit, context.now, "on-this-day") : onThisDay;
    return { gigs: listed(found, context), thisYear: Number(day.slice(0, 4)), artistName };
  },
  classNames: [
    { selector: ".c-gig-on-this-day", description: "On this day: the whole block" },
    { selector: ".c-gig-on-this-day__heading", description: "On this day: its heading" },
    { selector: ".c-gig-on-this-day__items", description: "On this day: the list of Gigs" },
    { selector: ".c-gig-on-this-day__item", description: "On this day: one Gig" },
    { selector: ".c-gig-on-this-day__date", description: "On this day: a Gig's date" },
    { selector: ".c-gig-on-this-day--years", description: "On this day, year-first layout: the whole block" },
    { selector: ".c-gig-on-this-day__year", description: "On this day, year-first layout: the year" },
    { selector: ".c-gig-on-this-day__ago", description: "On this day, year-first layout: how long ago, and what was played" },
    { selector: ".c-gig-on-this-day__what", description: "On this day, year-first layout: the Artist and where they played" },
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
}
.c-gig-on-this-day--years .c-gig-on-this-day__item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--bc-space-2);
}
.c-gig-on-this-day__year {
  font-family: var(--bc-font-heading);
  font-size: 1.5rem;
  color: var(--bc-color-primary);
}
.c-gig-on-this-day__ago {
  color: var(--bc-color-muted-text);
}
.c-gig-on-this-day__what {
  color: var(--bc-color-text);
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
export function GigHeader({ showTickets, data }: GigHeaderProps & { data: (SiteGig & { artistName?: string }) | null }) {
  if (!data) return null;
  return (
    <header className="c-gig-header">
      <GigEvents gigs={[data]} artistName={data.artistName ?? ""} />
      <h1>{data.venue}</h1>
      <p className="c-gig-header__date">
        <time dateTime={gigStart(data)}>{formatSiteDay(data.date)}</time>
        {data.time ? `, ${data.time}` : ""}
      </p>
      {gigPlace(data) ? <p className="c-gig-header__place">{gigPlace(data)}</p> : null}
      {showTickets ? <Tickets gig={data} block="c-gig-header" /> : null}
    </header>
  );
}

export const gigHeaderComponent = defineComponent<GigHeaderProps, (SiteGig & { artistName: string }) | null>({
  type: "gig-header",
  name: "Gig: venue and date",
  description: "The Gig's venue, date, place and tickets.",
  detailOf: "gig",
  schema: gigHeaderSchema,
  defaults: { showTickets: true },
  fields: [{ name: "showTickets", label: "Show tickets or status", kind: "checkbox" }],
  async load(_, context) {
    const gig = shownGig(context);
    return gig ? { ...gig, artistName: await artistNameOf(context.db, context.artistId) } : null;
  },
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
