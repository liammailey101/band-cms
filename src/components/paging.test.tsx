import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { listPageNumber, Pager, pageNumberOutOfRange, pageNumbersToShow, pagedPath, pageWindow, splitPagedPath } from "./paging";

describe("paging", () => {
  it("reads and writes stable page addresses", () => {
    expect(splitPagedPath("/news/page/3")).toEqual({ basePath: "/news", pageNumber: 3 });
    expect(splitPagedPath("/page/2")).toEqual({ basePath: "/", pageNumber: 2 });
    expect(splitPagedPath("/news/page/1")).toBeNull();
    expect(splitPagedPath("/news/page/03")).toBeNull();
    expect(splitPagedPath("/news/page/x")).toBeNull();
    expect(splitPagedPath("/news")).toBeNull();
    expect(pagedPath("/news", 1)).toBe("/news");
    expect(pagedPath("/news", 4)).toBe("/news/page/4");
    expect(pagedPath("/", 2)).toBe("/page/2");
  });

  it("slices items into pages, with at least one page", () => {
    expect(pageWindow(0, 10, 1)).toEqual({ pageCount: 1, offset: 0, limit: 10 });
    expect(pageWindow(25, 10, 3)).toEqual({ pageCount: 3, offset: 20, limit: 10 });
  });

  it("knows a page number no list on the Page reaches", () => {
    const list = (pageCount: number) => ({ paging: { pageNumber: 1, pageCount } });
    expect(pageNumberOutOfRange(1, [])).toBe(false);
    expect(pageNumberOutOfRange(2, [undefined])).toBe(true);
    expect(pageNumberOutOfRange(3, [list(2)])).toBe(true);
    expect(pageNumberOutOfRange(3, [list(2), list(5)])).toBe(false);
  });

  it("pages a list by a query name of its own when set to, as an old site did, jumping to the list", () => {
    const context = (query: string, pageNumber = 1) => ({ query: new URLSearchParams(query), pageNumber });
    expect(listPageNumber(context("page=3"), "page")).toBe(3);
    expect(listPageNumber(context("reviews=2&page=5"), "reviews")).toBe(2);
    // Anything but a whole number of 2 or more is page 1; the address's /page/N belongs to lists without a query name.
    for (const query of ["", "page=1", "page=0", "page=x", "page=2.5", "page=-3"]) expect(listPageNumber(context(query), "page")).toBe(1);
    expect(listPageNumber(context("", 4), "page")).toBe(1);
    expect(listPageNumber(context("page=4", 2), "")).toBe(2);

    const links = renderToStaticMarkup(<Pager basePath="/tour-dates" pageNumber={2} pageCount={3} label="Past shows: pages" param="page" anchor="past-shows" query="year=1979" />);
    expect(links).toContain('href="/tour-dates?year=1979#past-shows" rel="prev"');
    expect(links).toContain('href="/tour-dates?year=1979&amp;page=3#past-shows" rel="next"');
  });

  it("finds a query page number past its list's end, and lets /page/N reach only lists paged that way", () => {
    const byQuery = (pageNumber: number, pageCount: number) => ({ paging: { pageNumber, pageCount, param: "page" } });
    expect(pageNumberOutOfRange(1, [byQuery(3, 3)])).toBe(false);
    expect(pageNumberOutOfRange(1, [byQuery(4, 3)])).toBe(true);
    expect(pageNumberOutOfRange(2, [byQuery(1, 5)])).toBe(true);
  });

  it("shows the first, last and nearby page numbers", () => {
    expect(pageNumbersToShow(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbersToShow(10, 51)).toEqual([1, null, 8, 9, 10, 11, 12, null, 51]);
    expect(pageNumbersToShow(4, 51)).toEqual([1, 2, 3, 4, 5, 6, null, 51]);
  });
});

describe("the gig archive's paging", () => {
  it("won't page by the query names its filters use", async () => {
    const { gigArchiveComponent } = await import("./gigs");
    const base = { heading: "", pageSize: 20, showFilters: true, anchor: "" };
    expect(gigArchiveComponent.schema.safeParse({ ...base, pageParam: "year" }).success).toBe(false);
    expect(gigArchiveComponent.schema.safeParse({ ...base, pageParam: "venue" }).success).toBe(false);
    expect(gigArchiveComponent.schema.safeParse({ ...base, pageParam: "page" }).success).toBe(true);
    expect(gigArchiveComponent.schema.safeParse({ heading: "", pageSize: 20, showFilters: true }).data?.pageParam).toBe("");
  });
});
