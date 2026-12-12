import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import {
  createGig,
  deleteGig,
  discardGigDraft,
  editableGig,
  listGigs,
  publishGig,
  saveGigDraft,
  unpublishGig,
  type GigDraftInput,
} from "./gigs";
import { liveGig, upcomingGigs } from "./gigs-public";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { editor, designer, artist };
}

const form = (input: Partial<GigDraftInput> = {}): GigDraftInput => ({
  slug: "",
  date: "2027-03-14",
  time: "19:30",
  venue: "Ulster Hall",
  city: "Belfast",
  country: "UK",
  ticketUrl: "https://tickets.example/ulster-hall",
  status: "on-sale",
  supportActs: "The Starjets\n\n  Rudi  ",
  setList: "Jimmy Jimmy\nHere Comes the Summer\nTeenage Kicks",
  galleryUrl: "/photos/belfast-2027",
  ...input,
});

describe("Gigs", () => {
  it("are added by Editors with every field, as Drafts until published", async () => {
    const { editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, form());

    const editable = await editableGig(db, editor, artist.id, gig.id);
    expect(editable.status).toBe("draft");
    expect(editable.draft).toEqual({
      slug: "2027-03-14-ulster-hall",
      date: "2027-03-14",
      time: "19:30",
      venue: "Ulster Hall",
      city: "Belfast",
      country: "UK",
      ticketUrl: "https://tickets.example/ulster-hall",
      status: "on-sale",
      supportActs: ["The Starjets", "Rudi"],
      setList: ["Jimmy Jimmy", "Here Comes the Summer", "Teenage Kicks"],
      galleryUrl: "/photos/belfast-2027",
    });
    expect(await upcomingGigs(db, artist.id, "2026-12-10", 10)).toEqual([]);

    await publishGig(db, editor, artist.id, gig.id);
    expect((await upcomingGigs(db, artist.id, "2026-12-10", 10)).map((g) => g.venue)).toEqual(["Ulster Hall"]);
  });

  it("keep live as they are while changes wait, which can be discarded; unpublish and delete", async () => {
    const { editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, form());
    await publishGig(db, editor, artist.id, gig.id);

    await saveGigDraft(db, editor, artist.id, gig.id, form({ status: "sold-out", slug: "2027-03-14-ulster-hall" }));
    expect((await liveGig(db, artist.id, "2027-03-14-ulster-hall"))?.status).toBe("on-sale");
    expect((await editableGig(db, editor, artist.id, gig.id)).status).toBe("changed");
    await discardGigDraft(db, editor, artist.id, gig.id);
    expect((await editableGig(db, editor, artist.id, gig.id)).draft.status).toBe("on-sale");

    await unpublishGig(db, editor, artist.id, gig.id);
    expect(await liveGig(db, artist.id, "2027-03-14-ulster-hall")).toBeNull();
    await deleteGig(db, editor, artist.id, gig.id);
    expect((await listGigs(db, editor, artist.id)).total).toBe(0);
  });

  it("refuse a form with several problems, listing every one", async () => {
    const { editor, artist } = await givenTeam();
    await expect(createGig(db, editor, artist.id, form({ date: "", venue: "", ticketUrl: "http://x.test" }))).rejects.toMatchObject({
      problems: [
        { field: "date", code: "gig-date-invalid" },
        { field: "venue", code: "gig-venue-missing" },
        { field: "ticketUrl", code: "link-invalid" },
      ],
    });
  });

  it("add https:// to a ticket link typed without it", async () => {
    const { editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, form({ ticketUrl: "tickets.example/ulster" }));
    expect((await editableGig(db, editor, artist.id, gig.id)).draft.ticketUrl).toBe("https://tickets.example/ulster");
  });

  it.each([
    [{ date: "2027-02-30" }, "gig-date-invalid", "date"],
    [{ time: "25:00" }, "gig-time-invalid", "time"],
    [{ venue: " " }, "gig-venue-missing", "venue"],
    [{ status: "maybe" }, "gig-status-invalid", "status"],
    [{ ticketUrl: "http://tickets.example" }, "link-invalid", "ticketUrl"],
    [{ galleryUrl: "javascript:alert(1)" }, "gallery-link-invalid", "galleryUrl"],
    [{ setList: Array.from({ length: 101 }, (_, i) => `Song ${i}`).join("\n") }, "gig-list-too-long", "setList"],
  ])("refuse %j", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    await expect(createGig(db, editor, artist.id, form(change))).rejects.toMatchObject({ code, field });
  });

  it("get unique URL names, and are for Editors and owners only", async () => {
    const { editor, designer, artist } = await givenTeam();
    await createGig(db, editor, artist.id, form());
    const second = await createGig(db, editor, artist.id, form({ time: "21:30" }));
    expect((await editableGig(db, editor, artist.id, second.id)).draft.slug).toBe("2027-03-14-ulster-hall-2");
    await expect(createGig(db, editor, artist.id, form({ slug: "2027-03-14-ulster-hall" }))).rejects.toMatchObject({ code: "slug-taken" });
    await expect(createGig(db, designer, artist.id, form())).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("list for Staff a page at a time, by year or venue", async () => {
    const { editor, artist } = await givenTeam();
    await createGig(db, editor, artist.id, form({ date: "1979-05-01", venue: "Harp Bar" }));
    await createGig(db, editor, artist.id, form({ date: "1980-05-01", venue: "Ulster Hall" }));
    expect((await listGigs(db, editor, artist.id, { filter: { year: "1979" } })).items.map((g) => g.name)).toEqual(["Harp Bar, Belfast"]);
    expect((await listGigs(db, editor, artist.id, { filter: { venue: "ulster" } })).items.map((g) => g.date)).toEqual(["1980-05-01"]);
  });

  it("list by search, status and either date order", async () => {
    const { editor, artist } = await givenTeam();
    const harp = await createGig(db, editor, artist.id, form({ date: "1979-05-01", venue: "Harp Bar" }));
    const ulster = await createGig(db, editor, artist.id, form({ date: "1980-05-01", venue: "Ulster Hall" }));
    await createGig(db, editor, artist.id, form({ date: "1981-05-01", venue: "Barrowland", city: "Glasgow" }));
    await publishGig(db, editor, artist.id, harp.id);
    await publishGig(db, editor, artist.id, ulster.id);
    await saveGigDraft(db, editor, artist.id, ulster.id, form({ date: "1980-05-01", venue: "Ulster Hall", time: "20:00" }));
    const dates = async (filter: Record<string, string>) => (await listGigs(db, editor, artist.id, { filter })).items.map((g) => g.date);

    expect(await dates({ q: "glasgow" })).toEqual(["1981-05-01"]);
    expect(await dates({ status: "live" })).toEqual(["1979-05-01"]);
    expect(await dates({ status: "changed" })).toEqual(["1980-05-01"]);
    expect(await dates({ status: "draft" })).toEqual(["1981-05-01"]);
    expect(await dates({ status: "waiting" })).toEqual([]);
    expect(await dates({ sort: "oldest" })).toEqual(["1979-05-01", "1980-05-01", "1981-05-01"]);
    expect(await dates({})).toEqual(["1981-05-01", "1980-05-01", "1979-05-01"]);
  });
});
