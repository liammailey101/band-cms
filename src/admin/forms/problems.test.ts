import { describe, expect, it } from "vitest";
import { WorkspaceError } from "../workspace-error";
import { checkFields, checkFieldsAsync, FormProblems, need, problemsFromQuery, problemsQuery } from "./problems";
import { CHECKS } from "./rules";

describe("checking a whole form", () => {
  it("returns every field's value when all pass", () => {
    expect(checkFields({ title: () => need(CHECKS.title(" Kicks "), "title"), count: () => 3 })).toEqual({ title: "Kicks", count: 3 });
  });

  it("reports every problem at once, in field order, not just the first", () => {
    const run = () =>
      checkFields({
        title: () => need(CHECKS.title(""), "title"),
        venue: () => {
          throw new WorkspaceError("gig-venue-missing", "venue");
        },
        ticketUrl: () => need(CHECKS.link("http://x.test"), "ticketUrl"),
        city: () => "Belfast",
      });
    expect(run).toThrow(FormProblems);
    try {
      run();
    } catch (error) {
      expect((error as FormProblems).problems).toEqual([
        { field: "title", code: "title-missing" },
        { field: "venue", code: "gig-venue-missing" },
        { field: "ticketUrl", code: "link-invalid" },
      ]);
      // Still a WorkspaceError naming the first problem, for callers that know only one.
      expect(error).toMatchObject({ code: "title-missing", field: "title" });
    }
  });

  it("lets anything that is not a refusal through untouched", () => {
    expect(() => checkFields({ boom: () => { throw new TypeError("bug"); } })).toThrow(TypeError);
  });

  it("checks that look things up too, keeping each problem's detail", async () => {
    await expect(checkFieldsAsync({ title: async () => "Kicks", count: () => 3 })).resolves.toEqual({ title: "Kicks", count: 3 });
    const refused = checkFieldsAsync({
      title: () => need(CHECKS.title(""), "title"),
      videos: async () => {
        throw new WorkspaceError("video-invalid", "videos", "2");
      },
    });
    await expect(refused).rejects.toMatchObject({
      problems: [
        { field: "title", code: "title-missing" },
        { field: "videos", code: "video-invalid", detail: "2" },
      ],
    });
  });
});

describe("problems in the address", () => {
  it("round-trip, each with its message", () => {
    const query = problemsQuery([
      { field: "title", code: "title-missing" },
      { field: "ticketUrl", code: "link-invalid" },
    ]);
    expect(problemsFromQuery(Object.fromEntries(new URLSearchParams(query)))).toEqual([
      { field: "title", code: "title-missing", message: "Enter a title." },
      { field: "ticketUrl", code: "link-invalid", message: "Enter a full web address starting https://, such as https://tickets.example.com/gig." },
    ]);
  });

  it("carry a problem's detail, such as which video is at fault", () => {
    const query = new URLSearchParams(problemsQuery([{ field: "title", code: "title-missing" }, { field: "videos", code: "video-invalid", detail: "2" }]));
    expect(query.get("detail")).toBe("2");
  });

  it("read the older one-problem form too, and skip codes that are not ours", () => {
    expect(problemsFromQuery({ error: "gig-venue-missing", field: "venue" })).toEqual([{ field: "venue", code: "gig-venue-missing", message: "Enter the venue." }]);
    expect(problemsFromQuery({ error: "made-up" })).toEqual([]);
    expect(problemsFromQuery({ problems: "title:made-up,venue:gig-venue-missing" })).toEqual([{ field: "venue", code: "gig-venue-missing", message: "Enter the venue." }]);
    expect(problemsFromQuery({ problems: "gig-venue-missing,venue:gig-venue-missing" })).toEqual([{ field: "venue", code: "gig-venue-missing", message: "Enter the venue." }]);
    expect(problemsFromQuery({})).toEqual([]);
  });
});
