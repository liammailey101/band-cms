import Link from "next/link";
import { ADMIN_LISTS, pageSizesOf, type AdminList } from "@/admin/list-page-sizes";
import { adminPath } from "@/admin/paths";
import { AutoSubmitForm, WithoutScriptButton } from "./progressive-forms";
import { Label } from "@/admin/ui/label";
import { NativeSelect, NativeSelectOption } from "@/admin/ui/native-select";
import { cn } from "@/admin/ui/utils";
import { pageNumbersAround, type PageSlice } from "@/db/paging";

type Props = {
  /** The Workspace whose admin the list is in; null in the Platform admin, where `path` is the whole address and the page size is fixed. */
  workspace: string | null;
  /** The list's address inside the Workspace, such as `/artists/<id>/gigs`. */
  path: string;
  /** The list's other address settings (search, filters), kept on every page link. The page number is set by the pager. */
  query?: Record<string, string | undefined>;
  /** The address setting that holds the page number: `page`, unless two lists share a screen. */
  pageParam?: string;
  /** The id of the list's section, when it is not at the top of its screen, so page links land on it. */
  anchor?: string;
  list: AdminList;
  paged: PageSlice & { total: number };
  /** What the list holds, one and many: ["gig", "gigs"]. */
  noun: readonly [string, string];
  className?: string;
};

const linkClass =
  "inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-3 text-sm font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 outline-none";

/** The paging bar under every admin list: where you are ("Showing 26-50 of 312 gigs"), page links, and rows per page. */
export function ListPager({ workspace, path, query = {}, pageParam = "page", anchor, list, paged, noun, className }: Props) {
  const { choices } = pageSizesOf(list);
  const kept = Object.entries(query).filter((entry): entry is [string, string] => entry[0] !== pageParam && !!entry[1]);
  const hrefFor = (page: number) => {
    const search = new URLSearchParams(kept);
    if (page > 1) search.set(pageParam, String(page));
    return workspace === null ? addressOf(search) : adminPath(workspace, addressOf(search));
  };
  const hash = anchor ? `#${anchor}` : "";
  const addressOf = (search: URLSearchParams) => `${path}${search.size > 0 ? `?${search}` : ""}${hash}`;
  const back = addressOf(new URLSearchParams(kept));
  const nounShown = paged.total === 1 ? noun[0] : noun[1];
  const sizeId = `${list}-page-size`;

  return (
    <div className={cn("mt-6 flex flex-wrap items-center gap-x-6 gap-y-3", className)}>
      <p className="text-sm text-muted-foreground">
        {paged.total === 0
          ? `No ${noun[1]}`
          : paged.pageCount === 1
            ? `Showing all ${paged.total.toLocaleString("en-GB")} ${nounShown}`
            : `Showing ${paged.first.toLocaleString("en-GB")}–${paged.last.toLocaleString("en-GB")} of ${paged.total.toLocaleString("en-GB")} ${nounShown}`}
      </p>
      {paged.pageCount > 1 ? (
        <nav aria-label={`Pages of ${noun[1]}`}>
          <ul className="flex flex-wrap items-center gap-1">
            {paged.page > 1 ? (
              <li>
                <Link href={hrefFor(paged.page - 1)} className={linkClass}>
                  Previous<span className="sr-only"> page</span>
                </Link>
              </li>
            ) : null}
            {pageNumbersAround(paged.page, paged.pageCount).map((n, index) =>
              n === "gap" ? (
                <li key={`gap-${index}`} aria-hidden="true" className="px-1 text-muted-foreground">
                  …
                </li>
              ) : (
                <li key={n}>
                  <Link
                    href={hrefFor(n)}
                    aria-current={n === paged.page ? "page" : undefined}
                    className={cn(linkClass, n === paged.page && "bg-primary text-primary-foreground hover:bg-primary")}
                  >
                    <span className="sr-only">Page </span>
                    {n}
                  </Link>
                </li>
              ),
            )}
            {paged.page < paged.pageCount ? (
              <li>
                <Link href={hrefFor(paged.page + 1)} className={linkClass}>
                  Next<span className="sr-only"> page</span>
                </Link>
              </li>
            ) : null}
          </ul>
        </nav>
      ) : null}
      {workspace !== null && paged.total > choices[0] ? (
        <AutoSubmitForm method="post" action={adminPath(workspace, "/page-size")} className="ml-auto flex items-center gap-2">
          <input type="hidden" name="list" value={list} />
          <input type="hidden" name="back" value={back} />
          <Label htmlFor={sizeId} className="whitespace-nowrap">
            {ADMIN_LISTS[list] === "grid" ? "Per page" : "Rows per page"}
          </Label>
          <NativeSelect id={sizeId} name="size" size="sm" defaultValue={String(paged.size)}>
            {choices.map((size) => (
              <NativeSelectOption key={size} value={String(size)}>
                {size}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <WithoutScriptButton type="submit" variant="secondary" size="sm">
            Show
          </WithoutScriptButton>
        </AutoSubmitForm>
      ) : null}
    </div>
  );
}
