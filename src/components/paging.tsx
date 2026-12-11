import { z } from "zod";
import type { SettingsField } from "./definition";

/**
 * Paging shared by every list Component that pages. Page 1 of a list lives
 * at its Page's own address and page N at `<address>/page/N`, so every page
 * has a stable address that can be linked to, bookmarked and indexed. A list
 * can instead be paged by a query name of its own (`?page=N`, or `?reviews=N`
 * for a second list on the Page), with page links jumping to the list's
 * anchor, to keep an old site's addresses.
 */

const PAGED = /^(.*?)\/page\/([1-9]\d{0,4})$/;

/** A list Component's data says where it is in its pages, so a page number past every list's end is not found. */
export type PagedData = { paging: { pageNumber: number; pageCount: number; /** Set when the list is paged by this query name, not /page/N. */ param?: string } };

/** A list's own paging settings: a query name to page by ("" for /page/N), and the id its page links jump to ("" for none). */
export const pagingSchema = {
  pageParam: z.string().trim().regex(/^(?:[a-z][a-z0-9-]{0,19})?$/, "Lower-case letters, numbers and hyphens, starting with a letter").default(""),
  anchor: z.string().trim().regex(/^(?:[a-z][a-z0-9-]{0,39})?$/, "Lower-case letters, numbers and hyphens, starting with a letter").default(""),
};

export const pagingFields = [
  {
    name: "pageParam",
    label: "Page addresses",
    kind: "text",
    hint: "Optional. A name such as page gives later pages addresses like ?page=2, to keep an old site's; leave empty for /page/2. Two lists on a Page need different names.",
  },
  { name: "anchor", label: "Anchor", kind: "text", hint: "Optional. An id for this list, such as past-shows: its page links jump to it." },
] as const;

/**
 * How a paged list shows its pages, its count and an empty list: page links
 * above or below it; "Page 2 of 3 · 41 shows" above it (beside the page links
 * when they are above too); words for an empty list, or nothing at all.
 */
export const listShowingSchema = {
  pagerAt: z.enum(["below", "above"]).default("below"),
  showSummary: z.boolean().default(false),
  noun: z.string().trim().max(30).default(""),
  emptyText: z.string().trim().max(200).default(""),
  hideWhenEmpty: z.boolean().default(false),
};
export type ListShowing = { [K in keyof typeof listShowingSchema]: z.infer<(typeof listShowingSchema)[K]> };
export const LIST_SHOWING_DEFAULTS: ListShowing = { pagerAt: "below", showSummary: false, noun: "", emptyText: "", hideWhenEmpty: false };

/** The settings fields for how a list shows; `items` names what it lists, such as gigs. */
export function listShowingFields(items: string): SettingsField[] {
  return [
    { name: "pagerAt", label: "Page links", kind: "select", options: [{ value: "below", label: "Below the list" }, { value: "above", label: "Above the list" }] },
    { name: "showSummary", label: "Show the page count above the list", kind: "checkbox", hint: `As in: Page 1 of 3 · 41 ${items}. Only when there is more than one page.` },
    { name: "noun", label: "Count them as", kind: "text", hint: `Optional: the word visitors read in the page count, such as shows. Leave empty for ${items}.` },
    { name: "emptyText", label: "Words when there are none", kind: "text", hint: "Optional." },
    { name: "hideWhenEmpty", label: "Show nothing when there are none", kind: "checkbox" },
  ];
}

/**
 * The parts around a paged list, as its settings place them: what goes above
 * the list (count, page links) and below it (page links).
 */
export function listPagingParts(
  showing: Pick<ListShowing, "pagerAt" | "showSummary" | "noun">,
  pager: { basePath: string; pageNumber: number; pageCount: number; label: string; query?: string; param?: string; anchor?: string; total: number; items: string },
) {
  const { total, items, ...links } = pager;
  const summary = showing.showSummary && pager.pageCount > 1 ? `Page ${pager.pageNumber} of ${pager.pageCount} · ${total.toLocaleString("en-GB")} ${showing.noun || items}` : "";
  if (showing.pagerAt === "above") return { above: <Pager {...links} summary={summary} />, below: null };
  return { above: summary ? <p className="bc-list-summary">{summary}</p> : null, below: <Pager {...links} /> };
}

/** The page of the list a visitor asked for: from the list's own query name (anything but a whole number of 2 or more is page 1), else the address's /page/N. */
export function listPageNumber(context: { query: URLSearchParams; pageNumber: number }, pageParam: string) {
  if (!pageParam) return context.pageNumber;
  const asked = context.query.get(pageParam) ?? "";
  return /^[1-9]\d{0,4}$/.test(asked) ? Number(asked) : 1;
}

/** "/news/page/3" → the Page at "/news", page 3. Page 1 has no /page/1 address: that would be a second address for the same thing. */
export function splitPagedPath(path: string): { basePath: string; pageNumber: number } | null {
  const match = PAGED.exec(path);
  if (!match) return null;
  const pageNumber = Number(match[2]);
  if (pageNumber < 2) return null;
  return { basePath: match[1] || "/", pageNumber };
}

/** The address of page `pageNumber` of the list on the Page at `basePath`. */
export function pagedPath(basePath: string, pageNumber: number) {
  if (pageNumber <= 1) return basePath;
  return `${basePath === "/" ? "" : basePath}/page/${pageNumber}`;
}

/** Which slice of `total` items page `pageNumber` shows, `pageSize` to a page. A list always has at least one page, even if empty. */
export function pageWindow(total: number, pageSize: number, pageNumber: number) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return { pageCount, offset: (pageNumber - 1) * pageSize, limit: pageSize };
}

export function isPagedData(data: unknown): data is PagedData {
  return typeof data === "object" && data !== null && "paging" in data;
}

/**
 * Whether a page number asks for more than the Page has: true when it is past
 * page 1 and no list paged by /page/N reaches that far (or the Page has
 * none), or a list paged by its own query name was asked for a page past its end.
 */
export function pageNumberOutOfRange(pageNumber: number, data: unknown[]) {
  const lists = data.filter(isPagedData);
  // A list paged by its own query name, asked for a page past its end.
  if (lists.some((d) => d.paging.param && d.paging.pageNumber > d.paging.pageCount)) return true;
  if (pageNumber <= 1) return false;
  return !lists.some((d) => !d.paging.param && pageNumber <= d.paging.pageCount);
}

/** Visitors' page links: previous, every page number, next. Shared class names `bc-pager`. */
export function Pager({
  basePath,
  pageNumber,
  pageCount,
  label,
  query = "",
  param = "",
  anchor = "",
  summary = "",
}: {
  basePath: string;
  pageNumber: number;
  pageCount: number;
  label: string;
  /** Filters to keep on every page link, as a query string without "?". */
  query?: string;
  /** The list's own query name to page by; "" for /page/N. */
  param?: string;
  /** The id page links jump to; "" for none. */
  anchor?: string;
  /** Words before the links, such as "Page 2 of 3 · 41 shows"; "" for none. */
  summary?: string;
}) {
  if (pageCount <= 1) return null;
  const href = (n: number) => {
    const search = new URLSearchParams(query);
    if (param && n > 1) search.set(param, String(n));
    const searchText = search.toString();
    return `${param ? basePath : pagedPath(basePath, n)}${searchText ? `?${searchText}` : ""}${anchor ? `#${anchor}` : ""}`;
  };
  return (
    <nav className="bc-pager" aria-label={label}>
      {summary ? <p className="bc-pager__summary">{summary}</p> : null}
      <ul>
        {pageNumber > 1 ? (
          <li>
            <a href={href(pageNumber - 1)} rel="prev">
              Previous<span className="bc-visually-hidden"> page</span>
            </a>
          </li>
        ) : null}
        {pageNumbersToShow(pageNumber, pageCount).map((n, i) =>
          n === null ? (
            <li key={`gap-${i}`} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={n}>
              <a href={href(n)} aria-current={n === pageNumber ? "page" : undefined}>
                <span className="bc-visually-hidden">Page </span>
                {n}
              </a>
            </li>
          ),
        )}
        {pageNumber < pageCount ? (
          <li>
            <a href={href(pageNumber + 1)} rel="next">
              Next<span className="bc-visually-hidden"> page</span>
            </a>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

/** First, last, and two either side of the current page, with gaps (null) between; every page when there are few. */
export function pageNumbersToShow(pageNumber: number, pageCount: number): (number | null)[] {
  const wanted = new Set([1, pageCount]);
  for (let n = pageNumber - 2; n <= pageNumber + 2; n++) if (n >= 1 && n <= pageCount) wanted.add(n);
  const sorted = [...wanted].sort((a, b) => a - b);
  const shown: (number | null)[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) shown.push(n - sorted[i - 1] === 2 ? n - 1 : null);
    shown.push(n);
  });
  return shown;
}

/** Shared CSS for the pager and visually hidden text, in the `reset` layer with the other `bc-` classes. */
export const PAGING_CSS = `.bc-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.bc-pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-2);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
  max-width: 70ch;
}
.bc-pager__summary, .bc-list-summary {
  margin: 0;
  color: var(--bc-color-muted-text);
}
.bc-pager ul {
  flex: 1 1 auto;
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
  padding: 0;
  list-style: none;
}
.bc-pager a {
  display: inline-block;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: var(--bc-space-1) var(--bc-space-2);
  text-align: center;
}
.bc-pager a[aria-current="page"] {
  font-weight: 700;
  text-decoration: none;
}`;
