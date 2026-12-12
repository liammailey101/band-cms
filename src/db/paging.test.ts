import { describe, expect, it } from "vitest";
import { pageSlice, pageNumbersAround } from "./paging";

describe("pageSlice", () => {
  it("works out the rows of a page", () => {
    expect(pageSlice(312, { page: 2, size: 25 })).toEqual({ page: 2, size: 25, pageCount: 13, offset: 25, first: 26, last: 50 });
  });

  it("shows the last page for a page number past the end", () => {
    expect(pageSlice(312, { page: 99, size: 25 })).toMatchObject({ page: 13, offset: 300, first: 301, last: 312 });
  });

  it("treats a missing or nonsense page number as page 1", () => {
    expect(pageSlice(30, { page: Number.NaN, size: 25 })).toMatchObject({ page: 1, offset: 0 });
    expect(pageSlice(30, { page: -3, size: 25 })).toMatchObject({ page: 1, offset: 0 });
  });

  it("has one empty page when there is nothing", () => {
    expect(pageSlice(0, { page: 4, size: 25 })).toEqual({ page: 1, size: 25, pageCount: 1, offset: 0, first: 0, last: 0 });
  });
});

describe("pageNumbersAround", () => {
  it("lists every page when there are few", () => {
    expect(pageNumbersAround(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps the ends and the pages either side of the current one, with gaps", () => {
    expect(pageNumbersAround(7, 13)).toEqual([1, "gap", 6, 7, 8, "gap", 13]);
    expect(pageNumbersAround(2, 13)).toEqual([1, 2, 3, "gap", 13]);
    expect(pageNumbersAround(4, 13)).toEqual([1, 2, 3, 4, 5, "gap", 13]);
  });
});
