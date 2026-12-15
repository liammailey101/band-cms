import Link from "next/link";
import type { PageSlice } from "../../db/paging";

/** The paging line under a Platform admin list: "Showing 51–100 of 312 entries", with Previous and Next. */
export function PlatformPager({ path, query, paged, noun }: { path: string; query: Record<string, string | undefined>; paged: PageSlice & { total: number }; noun: readonly [string, string] }) {
  const hrefFor = (page: number) => {
    const search = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => e[0] !== "page" && !!e[1]));
    if (page > 1) search.set("page", String(page));
    return `${path}${search.size ? `?${search}` : ""}`;
  };
  const nounShown = paged.total === 1 ? noun[0] : noun[1];
  return (
    <nav aria-label="Pages" className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
      <p className="text-sm text-muted-foreground">{paged.total === 0 ? `No ${noun[1]}` : `Showing ${paged.first}–${paged.last} of ${paged.total} ${nounShown}`}</p>
      {paged.pageCount > 1 ? (
        <ul className="flex gap-2">
          {paged.page > 1 ? (
            <li>
              <Link href={hrefFor(paged.page - 1)} className="inline-flex h-9 items-center rounded-lg px-3 font-medium underline underline-offset-4 hover:bg-accent">
                Previous page
              </Link>
            </li>
          ) : null}
          {paged.page < paged.pageCount ? (
            <li>
              <Link href={hrefFor(paged.page + 1)} className="inline-flex h-9 items-center rounded-lg px-3 font-medium underline underline-offset-4 hover:bg-accent">
                Next page
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </nav>
  );
}
