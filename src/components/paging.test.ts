import { describe, expect, it } from "vitest";
import { pageNumberOutOfRange, pageNumbersToShow, pagedPath, pageWindow, splitPagedPath } from "./paging";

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

  it("shows the first, last and nearby page numbers", () => {
    expect(pageNumbersToShow(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbersToShow(10, 51)).toEqual([1, null, 8, 9, 10, 11, 12, null, 51]);
    expect(pageNumbersToShow(4, 51)).toEqual([1, 2, 3, 4, 5, 6, null, 51]);
  });
});
