import { describe, expect, it } from "vitest";
import { leadingColumns } from "./leading-columns";

const post = (title: string, hasCover = false, summary = "") => ({ title, hasCover, summary });
const titles = (columns: { title: string }[][]) => columns.map((column) => column.map((p) => p.title));

describe("leading news columns", () => {
  it("puts three posts or fewer one to a column, those with covers first", () => {
    expect(titles(leadingColumns([post("A"), post("B", true), post("C")]))).toEqual([["B"], ["A"], ["C"]]);
    expect(titles(leadingColumns([post("A")]))).toEqual([["A"]]);
    expect(leadingColumns([])).toEqual([]);
  });

  it("gives each post with a cover its own column on the left, and stacks short posts without one to even out the row", () => {
    const posts = [post("A", true, "x".repeat(100)), post("B"), post("C"), post("D"), post("E")];
    // A's cover makes its column tall: the four text-only posts share the other two columns, as evenly as the estimate finds.
    expect(titles(leadingColumns(posts))).toEqual([["A"], ["B"], ["C", "D", "E"]]);
    expect(titles(leadingColumns([post("A", true), post("B", true), post("C"), post("D")]))).toEqual([["A"], ["B"], ["C", "D"]]);
  });

  it("shows fewer posts rather than leave a column without one, or fit more covers than columns", () => {
    const covered = [post("A", true), post("B", true), post("C", true), post("D", true)];
    expect(titles(leadingColumns(covered))).toEqual([["A"], ["B"], ["C"]]);
    // Two covers and one text post fill the row; a second text post would need a column of its own.
    expect(titles(leadingColumns([post("A", true), post("B", true), post("C"), post("D", true)]))).toEqual([["A"], ["B"], ["C"]]);
  });

  it("keeps a row from growing far taller than three boxes", () => {
    const long = "x".repeat(600);
    const posts = [post("A", true, long), post("B", false, long), post("C", false, long), post("D", false, long), post("E", false, long)];
    expect(leadingColumns(posts).flat()).toHaveLength(3);
  });

  it("lets a taller row through when told to, as the old news page allowed", () => {
    // A's cover and long summary make the row about 530 pixels tall.
    const posts = [post("A", true, "x".repeat(500)), post("B"), post("C"), post("D")];
    expect(leadingColumns(posts).flat()).toHaveLength(3);
    expect(leadingColumns(posts, { tooTall: 620 }).flat()).toHaveLength(4);
  });
});
