import { describe, expect, it } from "vitest";
import { CONTENT_STATUS_CHOICES, filterChips, readListFilter, sortOf, type ListFilterSpec } from "./list-filter";

const GIGS: ListFilterSpec = {
  search: { label: "Search venues and cities" },
  status: CONTENT_STATUS_CHOICES,
  filters: [{ name: "year", label: "Year", pattern: /^\d{4}$/ }],
  sorts: [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
  ],
};

describe("reading a list's filters from its address", () => {
  it("keeps only the settings the list has, with values it knows", () => {
    expect(readListFilter(GIGS, { q: "  ulster ", status: "draft", year: "1979", sort: "oldest", page: "3", other: "x" })).toEqual({
      q: "ulster",
      status: "draft",
      year: "1979",
      sort: "oldest",
    });
    expect(readListFilter(GIGS, { q: "  ", status: "nonsense", year: "79", sort: "sideways" })).toEqual({});
  });

  it("leaves the first sort out, as it is the default", () => {
    expect(readListFilter(GIGS, { sort: "newest" })).toEqual({});
    expect(sortOf(GIGS, {})).toBe("newest");
    expect(sortOf(GIGS, { sort: "oldest" })).toBe("oldest");
  });

  it("caps a search at 100 characters", () => {
    expect(readListFilter(GIGS, { q: "x".repeat(150) }).q).toHaveLength(100);
  });
});

describe("filter chips", () => {
  it("names each filter in use, with the address that takes it away, keeping the sort", () => {
    expect(filterChips(GIGS, { q: "ulster", status: "changed", sort: "oldest" })).toEqual([
      { label: "Search: ulster", without: { status: "changed", sort: "oldest" } },
      { label: "Status: Unpublished changes", without: { q: "ulster", sort: "oldest" } },
    ]);
  });

  it("has none with no filters in use", () => {
    expect(filterChips(GIGS, { sort: "oldest" })).toEqual([]);
  });
});
