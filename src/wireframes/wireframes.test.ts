import { describe, expect, it } from "vitest";
import { keepLinksTo } from "./wireframes";

describe("fitting a wireframe's links to a Site", () => {
  const specs = [
    { type: "gig-upcoming", props: { moreLink: "/gigs", heading: "/gigs" } },
    { type: "search-box", props: { resultsPage: "/search" } },
    { type: "columns", slots: [[{ type: "button", props: { link: "/videos" } }]] },
  ];

  it("empties links to Pages the Site hasn't got and leaves out Components that need one", () => {
    expect(keepLinksTo(new Set(["/gigs"]))(specs)).toEqual([
      { type: "gig-upcoming", props: { moreLink: "/gigs", heading: "/gigs" } },
      { type: "columns", slots: [[{ type: "button", props: { link: "" } }]] },
    ]);
  });

  it("points links at the address the Site has that kind of Page at (#301)", () => {
    const moved = new Map([["/gigs", "/tour-dates"], ["/search", "/find"]]);
    expect(keepLinksTo(new Set(["/tour-dates", "/find", "/videos"]), moved)(specs)).toEqual([
      { type: "gig-upcoming", props: { moreLink: "/tour-dates", heading: "/gigs" } },
      { type: "search-box", props: { resultsPage: "/find" } },
      { type: "columns", slots: [[{ type: "button", props: { link: "/videos" } }]] },
    ]);
  });
});
