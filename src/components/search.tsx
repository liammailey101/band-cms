import { randomUUID } from "node:crypto";
import { z } from "zod";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { excerptParts, MAX_SEARCH_LENGTH, searchArtistContent, searchArtistProfile } from "../content/site-search";
import { fillUrlPattern } from "../content/url-pattern";
import type { ContentType } from "../db/schema";
import { defineComponent } from "./definition";
import { detailPatternFor } from "./detail-links";
import { pageWindow, Pager, type PagedData } from "./paging";
import { linkTarget } from "./site-links";

/**
 * Site search: the Site search Component (a search form and its paged
 * results) and a small Search box that sends visitors to it, such as from
 * the Site frame. Results are the Artist's live Content, each linking to its
 * address on this Site; Content types with no Detail layout on the Site are
 * left out, since their items have no address to link to.
 */

const TYPE_LABELS: Record<ContentType, string> = {
  news: "News",
  gig: "Gig",
  release: "Release",
  "photo-gallery": "Photo gallery",
  "video-gallery": "Video gallery",
  song: "Song",
};

const sitePath = z
  .string()
  .trim()
  .refine((text) => text === "" || (text.startsWith("/") && linkTarget(text) !== null && !text.includes("#")), "Use an address on this Site, such as /about.");

/** The words searched for, from the address's `q`. */
function queryOf(query: URLSearchParams) {
  return (query.get("q") ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
}

/** A matched excerpt, with the words that matched marked. */
function Excerpt({ excerpt, className, matchClassName }: { excerpt: string; className: string; matchClassName: string }) {
  const parts = excerptParts(excerpt);
  if (parts.length === 0) return null;
  return (
    <p className={className}>
      {parts.map((part, i) =>
        part.match ? (
          <mark key={i} className={matchClassName}>
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}

/* ---------- Site search ---------- */

/** Where `{query}` stands for what the visitor searched for. */
const QUERY_SLOT = "{query}";

const searchSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.enum(["10", "20", "50"]),
  aboutPage: sitePath,
  /** Empty means "Search this site". */
  label: z.string().trim().max(60).default(""),
  hideLabel: z.boolean().default(false),
  placeholder: z.string().trim().max(60).default(""),
  emptyText: z.string().trim().max(200).default(""),
  /** "list": one paged list, best match first; "groups": a heading per kind, up to a page's worth each, not paged. */
  layout: z.enum(["list", "groups"]).default("list"),
  /** One per line, "kind | Name", where kind is a Content type (news, gig, release, photo-gallery, video-gallery, song) or a News tag. */
  groupNames: z
    .string()
    .trim()
    .max(1000)
    .default("")
    .refine((text) => parseGroupNames(text) !== null, "Write one group per line, as kind | Name, such as gig | Shows."),
  /** One per line, "type | /page": where results of a Content type with no Detail layout on this Site link to, such as gig | /tour-dates. */
  listPages: z
    .string()
    .trim()
    .max(500)
    .default("")
    .refine((text) => parseListPages(text) !== null, "Write one per line, as type | /page, such as gig | /tour-dates."),
});
type SearchProps = z.infer<typeof searchSchema>;

/** "gig | Shows" lines as kind → name, in order; null if a line isn't in that form. */
function parseGroupNames(text: string): Map<string, string> | null {
  const names = new Map<string, string>();
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [kind, name, ...rest] = line.split("|").map((part) => part.trim());
    if (!kind || !name || rest.length > 0) return null;
    names.set(kind.toLowerCase(), name);
  }
  return names;
}

/** "gig | /tour-dates" lines as Content type → address on this Site; null if a line isn't in that form. */
function parseListPages(text: string): Map<ContentType, string> | null {
  const names = parseGroupNames(text);
  if (!names) return null;
  for (const [type, path] of names) {
    if (!(type in TYPE_LABELS) || !sitePath.safeParse(path).success || path === "") return null;
  }
  return names as Map<ContentType, string>;
}

type SearchResult = { title: string; href: string; kind: string; date: string | null; dateLabel: string | null; excerpt: string };
type ResultGroup = { name: string; results: SearchResult[] };
type SearchData = PagedData & { query: string; total: number; results: SearchResult[]; groups: ResultGroup[] | null; basePath: string; artist: SearchResult | null };

/** `showKind`: off in grouped results, whose group heading says it. */
function ResultList({ results, titleLevel, showKind }: { results: SearchResult[]; titleLevel: "h2" | "h3" | "h4"; showKind: boolean }) {
  const Title = titleLevel;
  return (
    <ol className="c-site-search__results">
      {results.map((result, i) => (
        <li key={i} className="c-site-search__result">
          <Title className="c-site-search__title">
            <a href={result.href}>{result.title}</a>
          </Title>
          {showKind || result.date ? (
            <p className="c-site-search__meta">
              {showKind ? result.kind : null}
              {showKind && result.date ? " · " : null}
              {result.date && result.dateLabel ? <time dateTime={result.date}>{result.dateLabel}</time> : null}
            </p>
          ) : null}
          <Excerpt excerpt={result.excerpt} className="c-site-search__excerpt" matchClassName="c-site-search__match" />
        </li>
      ))}
    </ol>
  );
}

export function SiteSearch({ heading, label, hideLabel, placeholder, emptyText, data }: SearchProps & { data: SearchData }) {
  const { query, total, results, groups, paging, basePath, artist } = data;
  // Rendered on the server only, so a fresh id keeps two search forms on one Page apart.
  const inputId = `c-site-search-${randomUUID().slice(0, 8)}`;
  const GroupHeading = heading ? "h3" : "h2";
  const titleLevel = groups ? (heading ? "h4" : "h3") : heading ? "h3" : "h2";
  const nothingFound = emptyText
    ? // A function, so the visitor's words go in as typed (never read as "$&" patterns).
      emptyText.replaceAll(QUERY_SLOT, () => query)
    : `No ${artist ? "news, gigs, releases or galleries" : "results"} for “${query}”. Try other words, or fewer of them.`;
  return (
    <section className="c-site-search" aria-label={heading ? undefined : "Search"}>
      {heading ? <h2 className="c-site-search__heading">{heading}</h2> : null}
      <form role="search" aria-label="Site search" method="get" action={basePath} className="c-site-search__form">
        <label htmlFor={inputId} className={hideLabel && placeholder ? "c-site-search__label bc-visually-hidden" : "c-site-search__label"}>
          {label || "Search this site"}
        </label>
        <input
          id={inputId}
          className="c-site-search__input"
          type="search"
          name="q"
          defaultValue={query}
          placeholder={placeholder || undefined}
          maxLength={MAX_SEARCH_LENGTH}
        />
        <button type="submit" className="bc-button c-site-search__button">
          Search
        </button>
      </form>
      {artist ? (
        <p className="c-site-search__artist">
          <a href={artist.href}>{artist.title}</a>
        </p>
      ) : null}
      {query ? (
        <p className="c-site-search__summary">
          {total === 0
            ? nothingFound
            : `${total} ${total === 1 ? "result" : "results"} for “${query}”${paging.pageCount > 1 ? `, page ${paging.pageNumber} of ${paging.pageCount}` : ""}.`}
        </p>
      ) : null}
      {groups
        ? groups.map((group) => (
            <div key={group.name} className="c-site-search__group">
              <GroupHeading className="c-site-search__group-heading">{group.name}</GroupHeading>
              <ResultList results={group.results} titleLevel={titleLevel} showKind={false} />
            </div>
          ))
        : results.length > 0 ? <ResultList results={results} titleLevel={titleLevel} showKind /> : null}
      <Pager
        basePath={basePath}
        pageNumber={paging.pageNumber}
        pageCount={paging.pageCount}
        label="Search results pages"
        query={query ? new URLSearchParams({ q: query }).toString() : ""}
      />
    </section>
  );
}

/** How many of the best matches grouped results are drawn from. */
const GROUPED_LIMIT = 500;

type KeyedResult = SearchResult & { groupKey: string };
const withoutGroupKey = ({ groupKey: _, ...result }: KeyedResult): SearchResult => result;

/** A result's group: a News post's first tag by name that has a group name (as Detail layouts choose, CONTEXT.md), else its Content type. */
function groupKeyOf(hit: { type: ContentType; tags: string[] }, names: Map<string, string>) {
  const tags = hit.tags.map((tag) => tag.toLowerCase()).sort();
  return (hit.type === "news" && tags.find((tag) => names.has(tag))) || hit.type;
}

/** Results in groups: the named ones in the Designer's order, then the rest in Content type order; up to `size` each. */
function groupResults(results: KeyedResult[], names: Map<string, string>, size: number): ResultGroup[] {
  const order = [...names.keys(), ...(Object.keys(TYPE_LABELS) as ContentType[]).filter((type) => !names.has(type))];
  return order.flatMap((key) => {
    const inGroup = results.filter((result) => result.groupKey === key).slice(0, size);
    if (inGroup.length === 0) return [];
    return [{ name: names.get(key) ?? TYPE_LABELS[key as ContentType], results: inGroup.map(withoutGroupKey) }];
  });
}

export const siteSearchComponent = defineComponent<SearchProps, SearchData>({
  type: "site-search",
  // Search results, for whatever the visitor asked.
  perVisitor: true,
  name: "Site search",
  description: "A search form and its results: the Artist's news, gigs, releases and galleries, each linking to its page on this Site.",
  schema: searchSchema,
  defaults: {
    heading: "",
    pageSize: "10",
    aboutPage: "",
    label: "",
    hideLabel: false,
    placeholder: "",
    emptyText: "",
    layout: "list",
    groupNames: "",
    listPages: "",
  },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "pageSize",
      label: "Results per page (or per group)",
      kind: "select",
      options: [
        { value: "10", label: "10" },
        { value: "20", label: "20" },
        { value: "50", label: "50" },
      ],
    },
    {
      name: "aboutPage",
      label: "About Page",
      kind: "text",
      hint: "Optional, such as /about. When the Artist's name, bio or Line-up matches, a link to it shows above the results.",
    },
    { name: "label", label: "Search box label", kind: "text", hint: "Optional. Leave empty for Search this site." },
    { name: "hideLabel", label: "Hide the label", kind: "checkbox", hint: "Only with a placeholder, which says what to type, beside the Search button. Screen readers still read the label." },
    { name: "placeholder", label: "Placeholder", kind: "text", hint: "Optional. Shown in the empty box, such as Songs, shows, news…" },
    { name: "emptyText", label: "When nothing matches", kind: "text", hint: `Optional. ${QUERY_SLOT} stands for the search, such as Nothing found for “${QUERY_SLOT}”.` },
    {
      name: "layout",
      label: "Results",
      kind: "select",
      options: [
        { value: "list", label: "One list, best match first, in pages" },
        { value: "groups", label: "Grouped by kind, each with a heading" },
      ],
    },
    {
      name: "groupNames",
      label: "Group names",
      kind: "textarea",
      hint: "Optional, for grouped results. One per line, as kind | Name, in the order to show them: news, gig, release, photo-gallery, video-gallery, song, or a News tag (its posts get a group of their own), such as gig | Shows.",
    },
    {
      name: "listPages",
      label: "Pages for kinds with no item pages",
      kind: "textarea",
      hint: "Optional. One per line, as type | /page: results of a type with no Detail layout on this Site link to that Page, such as gig | /tour-dates.",
    },
  ],
  async load({ pageSize, aboutPage, layout, groupNames, listPages }, context) {
    const query = queryOf(context.query);
    const size = Number(pageSize);
    const lists = parseListPages(listPages) ?? new Map<ContentType, string>();
    // Content with a Detail layout on this Site (a main one, or one for a tag), or a Page its results link to.
    const types = [
      ...new Set([
        ...(Object.keys(context.detailPatterns) as ContentType[]).filter((type) => context.detailPatterns[type]),
        ...(context.taggedDetailPatterns ?? []).map((t) => t.contentType),
        ...lists.keys(),
      ]),
    ];
    const grouped = layout === "groups";
    const offset = grouped ? 0 : (context.pageNumber - 1) * size;
    const [found, artist] = await Promise.all([
      // Grouped results aren't paged: enough of the best to fill each group.
      searchArtistContent(context.db, context.artistId, query, { types, now: context.now, limit: grouped ? GROUPED_LIMIT : size, offset }),
      aboutPage && context.pageNumber === 1 ? searchArtistProfile(context.db, context.artistId, query) : null,
    ]);
    const names = parseGroupNames(groupNames) ?? new Map<string, string>();
    const results: KeyedResult[] = found.hits.flatMap((hit) => {
      const day = hit.date instanceof Date ? isoSiteDate(hit.date) : hit.date;
      const date = hit.date instanceof Date ? hit.date : hit.date ? middayOf(hit.date) : undefined;
      const pattern = detailPatternFor(context, hit.type, hit.tags);
      const listPage = lists.get(hit.type);
      // A post with none of the tags that have layouts, on a Site with no main layout, has no address here.
      if (!pattern && !listPage) return [];
      return {
        groupKey: groupKeyOf(hit, names),
        title: hit.title,
        href: pattern ? fillUrlPattern(pattern, { slug: hit.slug, date }) : listPage!,
        kind: TYPE_LABELS[hit.type],
        date: day,
        dateLabel: day ? formatSiteDay(day) : null,
        excerpt: hit.excerpt,
      };
    });
    const groups = grouped ? groupResults(results, names, size) : null;
    return {
      query,
      // Grouped results aren't paged, so they count what they show.
      total: groups ? groups.reduce((sum, group) => sum + group.results.length, 0) : found.total,
      results: grouped ? [] : results.map(withoutGroupKey),
      groups,
      artist: artist ? { title: `About ${artist.name}`, href: aboutPage, kind: "Artist", date: null, dateLabel: null, excerpt: artist.excerpt } : null,
      basePath: context.basePath,
      paging: { pageNumber: context.pageNumber, pageCount: grouped ? 1 : pageWindow(found.total, size, context.pageNumber).pageCount },
    };
  },
  classNames: [
    { selector: ".c-site-search", description: "Site search: the whole search, form and results" },
    { selector: ".c-site-search__heading", description: "Site search: its heading" },
    { selector: ".c-site-search__form", description: "Site search: the search form" },
    { selector: ".c-site-search__label", description: "Site search: the form's label" },
    { selector: ".c-site-search__input", description: "Site search: the search box" },
    { selector: ".c-site-search__button", description: "Site search: the Search button" },
    { selector: ".c-site-search__artist", description: "Site search: the link to the about Page, when the Artist matches" },
    { selector: ".c-site-search__summary", description: "Site search: how many results were found" },
    { selector: ".c-site-search__group", description: "Site search: one group of results, in grouped results" },
    { selector: ".c-site-search__group-heading", description: "Site search: a group's heading" },
    { selector: ".c-site-search__results", description: "Site search: the list of results" },
    { selector: ".c-site-search__result", description: "Site search: one result" },
    { selector: ".c-site-search__title", description: "Site search: a result's title, linking to it" },
    { selector: ".c-site-search__meta", description: "Site search: a result's kind and date" },
    { selector: ".c-site-search__excerpt", description: "Site search: a piece of a result's text" },
    { selector: ".c-site-search__match", description: "Site search: a matched word in that text (a mark)" },
  ],
  css: `.c-site-search {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-site-search__heading {
  margin-block-end: var(--bc-space-3);
}
.c-site-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--bc-space-2);
}
.c-site-search__label {
  flex-basis: 100%;
  font-weight: 700;
}
.c-site-search__input {
  flex: 1 1 16rem;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-site-search__input::placeholder {
  color: var(--bc-color-muted-text);
  opacity: 1;
}
.c-site-search__button {
  min-height: 44px;
}
.c-site-search__artist {
  margin-block-start: var(--bc-space-3);
  font-weight: 700;
}
.c-site-search__summary {
  margin-block: var(--bc-space-3);
}
.c-site-search__group + .c-site-search__group {
  margin-block-start: var(--bc-space-4);
}
.c-site-search__group-heading {
  margin-block-end: var(--bc-space-2);
}
.c-site-search__results {
  display: grid;
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-site-search__meta {
  color: var(--bc-color-muted-text);
}
.c-site-search__match {
  background: none;
  color: inherit;
  font-weight: 700;
}`,
  render: SiteSearch,
});

/* ---------- Search box ---------- */

const boxSchema = z.object({
  resultsPage: sitePath.refine((text) => text !== "", "Choose the Page with the Site search on it."),
  label: z.string().trim().min(1).max(60),
});
type BoxProps = z.infer<typeof boxSchema>;

/** A small search form that shows its results on the Site search Page, such as in the Site frame's header area. */
export function SearchBox({ resultsPage, label }: BoxProps) {
  const inputId = `c-search-box-${randomUUID().slice(0, 8)}`;
  return (
    <form role="search" aria-label={label} method="get" action={resultsPage} className="c-search-box">
      <label htmlFor={inputId} className="bc-visually-hidden">
        {label}
      </label>
      <input id={inputId} className="c-search-box__input" type="search" name="q" maxLength={MAX_SEARCH_LENGTH} />
      <button type="submit" className="bc-button c-search-box__button">
        Search
      </button>
    </form>
  );
}

export const searchBoxComponent = defineComponent<BoxProps>({
  type: "search-box",
  name: "Search box",
  description: "A small search form that shows its results on the Page with the Site search. Fits in the Site frame.",
  schema: boxSchema,
  defaults: { resultsPage: "/search", label: "Search this site" },
  fields: [
    { name: "resultsPage", label: "Results Page", kind: "text", hint: "The address of the Page with the Site search Component, such as /search." },
    { name: "label", label: "Name for screen readers", kind: "text" },
  ],
  classNames: [
    { selector: ".c-search-box", description: "Search box: the form" },
    { selector: ".c-search-box__input", description: "Search box: the search box itself" },
    { selector: ".c-search-box__button", description: "Search box: the Search button" },
  ],
  css: `.c-search-box {
  display: flex;
  justify-content: flex-end;
  gap: var(--bc-space-1);
  max-width: var(--bc-content-width);
  margin: var(--bc-space-2) auto;
  padding-inline: var(--bc-space-3);
}
.c-search-box__input {
  min-width: 0;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-search-box__button {
  min-height: 44px;
}`,
  render: SearchBox,
});
