import { describe, expect, it } from "vitest";
import { QUESTION_ROWS } from "./question-rows";
import { REDIRECT_ROWS } from "./redirect-rows";

describe("redirects as rows", () => {
  const stored = "# From the old site\n/discography | /music\n/gallery/{slug} | /photos/{slug}\n/articles/{slug} | news";

  it("reads the stored lines into rows and writes them back unchanged", () => {
    const rows = REDIRECT_ROWS.parse(stored);
    expect(rows).toEqual([
      { from: "", to: "", note: "From the old site" },
      { from: "/discography", to: "/music", note: null },
      { from: "/gallery/{slug}", to: "/photos/{slug}", note: null },
      { from: "/articles/{slug}", to: "news", note: null },
    ]);
    expect(REDIRECT_ROWS.format(rows)).toBe(stored);
  });

  it("leaves out empty rows and names the row at fault, counting empty ones", () => {
    const rows = [...REDIRECT_ROWS.parse(stored), REDIRECT_ROWS.empty(), { from: "discography", to: "/music", note: null }];
    expect(REDIRECT_ROWS.format(rows).split("\n")).toHaveLength(5);
    expect(REDIRECT_ROWS.check(rows)).toEqual({ row: 5, message: "The old address must start with /." });
    expect(REDIRECT_ROWS.check(REDIRECT_ROWS.parse(stored))).toBeNull();
    // Saved as written, "#gallery" would become a note: it is refused instead.
    expect(REDIRECT_ROWS.check([{ from: "#gallery", to: "/photos", note: null }])).toEqual({ row: 0, message: "The old address must start with /." });
  });
});

describe("enquiry questions as rows", () => {
  const stored = "Name | text | required\nType of event | choice: Wedding, Festival\nVenue | text: 2 to 100 | required | when Type of event is Wedding\nYour email | reply email";

  it("reads each part into its field and writes the same questions back", () => {
    const rows = QUESTION_ROWS.parse(stored);
    expect(rows[1]).toEqual({ label: "Type of event", type: "choice", details: "Wedding, Festival", required: false, when: "" });
    expect(rows[2]).toEqual({ label: "Venue", type: "text", details: "2 to 100", required: true, when: "Type of event is Wedding" });
    expect(QUESTION_ROWS.format(rows)).toBe(stored);
    expect(QUESTION_ROWS.format(QUESTION_ROWS.parse("Message"))).toBe("Message | text");
    expect(QUESTION_ROWS.check(rows)).toBeNull();
  });

  it("names the first question that can't be used, and why", () => {
    const rows = QUESTION_ROWS.parse(stored);
    rows[1] = { ...rows[1], details: "Wedding" };
    expect(QUESTION_ROWS.check(rows)).toEqual({ row: 1, message: "List at least two choices, separated by commas, up to 30." });
    expect(QUESTION_ROWS.check([...QUESTION_ROWS.parse(stored), { label: "Other email", type: "reply email", details: "", required: false, when: "" }])).toEqual({
      row: 4,
      message: "Only one question can be the reply email.",
    });
    rows[1] = { ...rows[1], details: "Wedding, Festival" };
    rows[2] = { ...rows[2], when: "Type of event is Birthday" };
    expect(QUESTION_ROWS.check(rows)?.message).toMatch(/^Asked only when must name an earlier choice question/);
    expect(QUESTION_ROWS.check([{ label: "", type: "choice", details: "Yes, No", required: true, when: "" }])).toEqual({ row: 0, message: "Give it a label." });
  });

  it("keeps what the rows can't show, for the check to name, rather than dropping it", () => {
    const odd = "Name | text | optional\nPhone | phone | required |  | extra";
    const rows = QUESTION_ROWS.parse(odd);
    expect(QUESTION_ROWS.format(rows)).toBe(odd);
    expect(QUESTION_ROWS.check(rows)).toEqual({ row: 0, message: expect.stringMatching(/^Use the fields above/) });
  });
});
