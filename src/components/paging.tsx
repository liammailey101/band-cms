/**
 * Paging shared by every list Component that pages (news now; gigs,
 * releases and galleries later). Page 1 of a list lives at its Page's own
 * address and page N at `<address>/page/N`, so every page has a stable
 * address that can be linked to, bookmarked and indexed.
 */

const PAGED = /^(.*?)\/page\/([1-9]\d{0,4})$/;

/** A list Component's data says where it is in its pages, so a page number past every list's end is not found. */
export type PagedData = { paging: { pageNumber: number; pageCount: number } };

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
 * page 1 and no list on the Page reaches that far (or the Page has no list).
 */
export function pageNumberOutOfRange(pageNumber: number, data: unknown[]) {
  if (pageNumber <= 1) return false;
  return !data.some((d) => isPagedData(d) && pageNumber <= d.paging.pageCount);
}

/** Visitors' page links: previous, every page number, next. Shared class names `bc-pager`. */
export function Pager({
  basePath,
  pageNumber,
  pageCount,
  label,
  query = "",
}: {
  basePath: string;
  pageNumber: number;
  pageCount: number;
  label: string;
  /** Filters to keep on every page link, as a query string without "?". */
  query?: string;
}) {
  if (pageCount <= 1) return null;
  const href = (n: number) => `${pagedPath(basePath, n)}${query ? `?${query}` : ""}`;
  return (
    <nav className="bc-pager" aria-label={label}>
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
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
  max-width: 70ch;
}
.bc-pager ul {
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
