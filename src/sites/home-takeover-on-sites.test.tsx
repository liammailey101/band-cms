import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setSitePlan, whatStopsOnStandard } from "../billing/plan";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { addComponent, createPage, createPreviewLink, editablePage, openSiteFrame, publishPage, updateComponent, updatePageSettings } from "../page-builder/page-builder";
import { bookedTakeovers, bookHomeTakeover, cancelHomeTakeover } from "./home-takeover";
import { nextScheduledChange } from "./page-cache";
import { eq } from "drizzle-orm";
import { sites } from "../db/schema";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const booked = new Date("2027-03-01T12:00:00Z");
const utc = (iso: string) => new Date(iso);

async function givenPlusSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  await setSitePlan(db, workspace.id, site.id, "plus", null);
  const home = await givenTextPage(owner, site.id, "Home", "", "Usual home");
  const launch = await givenTextPage(owner, site.id, "Launch", "launch", "New album");
  return { workspace, owner, site, home, launch };
}

type Owner = Awaited<ReturnType<typeof givenStaff>>;

async function givenTextPage(owner: Owner, siteId: string, title: string, slug: string, text: string) {
  const page = slug ? await createPage(db, owner, siteId, { title, slug }) : await homeOf(owner, siteId);
  await addComponent(db, owner, page.id, "rich-text");
  const placed = (await editablePage(db, owner, page.id)).draft.components.at(-1)!;
  const form = new FormData();
  form.set("blocks", text);
  await updateComponent(db, owner, page.id, placed.id, form);
  await publishPage(db, owner, page.id);
  return page;
}

async function homeOf(owner: Owner, siteId: string) {
  const [home] = await db.query.pages.findMany({ where: (p, { and, eq }) => and(eq(p.siteId, siteId), eq(p.path, "/")) });
  return home ?? (await createPage(db, owner, siteId, { title: "Home", slug: "" }));
}

async function homeAt(site: { id: string; artistId: string }, now: Date) {
  const resolved = await resolveSitePath(db, site, [], now);
  if ("refused" in resolved || "redirect" in resolved) return "";
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns };
  return renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} />);
}

describe("Home takeovers", () => {
  it("show the booked Page at the home address from its start until its end, UK time", async () => {
    const { owner, site, launch } = await givenPlusSite();
    // 1 June is in British Summer Time: 09:00 UK is 08:00 UTC.
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    expect(await homeAt(site, utc("2027-06-01T07:59:59Z"))).toContain("Usual home");
    expect(await homeAt(site, utc("2027-06-01T08:00:00Z"))).toContain("New album");
    expect(await homeAt(site, utc("2027-06-02T07:59:59Z"))).toContain("New album");
    expect(await homeAt(site, utc("2027-06-02T08:00:00Z"))).toContain("Usual home");
    // The Page keeps its own address too.
    expect(await bookedTakeovers(db, site.id, booked)).toMatchObject([{ title: "Launch", path: "/launch", isLive: true }]);
  });

  it("asks cached pages to be loaded again at both edges", async () => {
    const { owner, site, launch } = await givenPlusSite();
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    expect(await nextScheduledChange(db, site.artistId, booked)).toEqual(utc("2027-06-01T08:00:00Z"));
    expect(await nextScheduledChange(db, site.artistId, utc("2027-06-01T10:00:00Z"))).toEqual(utc("2027-06-02T08:00:00Z"));
    expect(await nextScheduledChange(db, site.artistId, utc("2027-06-02T08:00:00Z"))).toBeNull();
  });

  it("refuses overlapping bookings, times out of order or past, and the home Page itself", async () => {
    const { owner, site, home, launch } = await givenPlusSite();
    const splash = await givenTextPage(owner, site.id, "Splash", "splash", "Splash");
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    await expect(bookHomeTakeover(db, owner, splash.id, { startsAt: "2027-06-02T08:59", endsAt: "2027-06-03T09:00" }, booked)).rejects.toMatchObject({ code: "takeover-overlaps" });
    // Touching is not overlapping.
    await bookHomeTakeover(db, owner, splash.id, { startsAt: "2027-06-02T09:00", endsAt: "2027-06-03T09:00" }, booked);
    // A Page may move its own booking.
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-05-31T09:00", endsAt: "2027-06-02T09:00" }, booked);
    await expect(bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-02T09:00", endsAt: "2027-06-01T09:00" }, booked)).rejects.toMatchObject({ code: "takeover-end-before-start" });
    await expect(bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-01-01T09:00", endsAt: "2027-01-02T09:00" }, booked)).rejects.toMatchObject({ code: "takeover-ended" });
    await expect(bookHomeTakeover(db, owner, launch.id, { startsAt: "", endsAt: "soon" }, booked)).rejects.toMatchObject({
      problems: [
        { field: "takeoverStartsAt", code: "takeover-start-invalid" },
        { field: "takeoverEndsAt", code: "takeover-end-invalid" },
      ],
    });
    await expect(bookHomeTakeover(db, owner, home.id, { startsAt: "2027-07-01T09:00", endsAt: "2027-07-02T09:00" }, booked)).rejects.toMatchObject({ code: "takeover-not-allowed" });
    await cancelHomeTakeover(db, owner, launch.id);
    expect((await bookedTakeovers(db, site.id, booked)).map((t) => t.title)).toEqual(["Splash"]);
  });

  it("shows the Page in or out of the Site frame by its own setting", async () => {
    const { owner, site, launch } = await givenPlusSite();
    await publishPage(db, owner, (await openSiteFrame(db, owner, site.id)).id);
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    const during = utc("2027-06-01T12:00:00Z");
    expect(await homeAt(site, during)).toMatch(/c-header[\s\S]*New album/);
    await updatePageSettings(db, owner, launch.id, { title: "Launch", slug: "launch", seoTitle: "", seoDescription: "", hideFrame: true });
    await publishPage(db, owner, launch.id);
    expect(await homeAt(site, during)).not.toContain("c-header");
  });

  it("needs Plus: refused on Standard, and moving back to Standard lists then cancels bookings", async () => {
    const { workspace, owner, site, launch } = await givenPlusSite();
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2099-06-01T09:00", endsAt: "2099-06-02T09:00" }, booked);
    expect(await whatStopsOnStandard(db, site.id)).toContainEqual({
      feature: "Home takeovers",
      stops: ["Launch (/launch), from 1 June 2099 at 09:00 to 2 June 2099 at 09:00: this booking is cancelled"],
    });
    await setSitePlan(db, workspace.id, site.id, "standard", null);
    expect(await bookedTakeovers(db, site.id, booked)).toEqual([]);
    await expect(bookHomeTakeover(db, owner, launch.id, { startsAt: "2099-06-01T09:00", endsAt: "2099-06-02T09:00" }, booked)).rejects.toMatchObject({ code: "takeover-needs-plus" });
  });

  it("tells Staff in previews of the home Page and of the booked Page", async () => {
    const { owner, site, home, launch } = await givenPlusSite();
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    const noteAt = async (pageId: string) => {
      const token = await createPreviewLink(db, owner, pageId, { now: booked });
      const resolved = await resolveSitePath(db, site, ["_preview", token], booked);
      return "previewNote" in resolved ? resolved.previewNote : undefined;
    };
    expect(await noteAt(home.id)).toBe(
      "Home takeover booked (UK time): Launch (/launch), from 1 June 2027 at 09:00 to 2 June 2027 at 09:00. Visitors see that Page here instead during that time.",
    );
    expect(await noteAt(launch.id)).toContain("Visitors see this Page at the home address during that time.");
    const other = await givenTextPage(owner, site.id, "Other", "other", "Other");
    expect(await noteAt(other.id)).toBeNull();
  });

  it("keeps to GMT in winter and refuses a time the clocks skip", async () => {
    const { owner, site, launch } = await givenPlusSite();
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-12-01T09:00", endsAt: "2027-12-01T17:00" }, booked);
    expect(await homeAt(site, utc("2027-12-01T08:59:59Z"))).toContain("Usual home");
    expect(await homeAt(site, utc("2027-12-01T09:00:00Z"))).toContain("New album");
    expect(await homeAt(site, utc("2027-12-01T17:00:00Z"))).toContain("Usual home");
    // Clocks go forward at 01:00 on 28 March 2027: 01:30 never happens.
    await expect(bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-03-28T01:30", endsAt: "2027-03-28T12:00" }, booked)).rejects.toMatchObject({
      problems: [{ field: "takeoverStartsAt", code: "takeover-start-invalid" }],
    });
  });

  it("shows the usual home Page on a Site no longer on Plus, whatever is booked", async () => {
    const { owner, site, launch } = await givenPlusSite();
    await bookHomeTakeover(db, owner, launch.id, { startsAt: "2027-06-01T09:00", endsAt: "2027-06-02T09:00" }, booked);
    await db.update(sites).set({ plan: "standard" }).where(eq(sites.id, site.id));
    expect(await homeAt(site, utc("2027-06-01T12:00:00Z"))).toContain("Usual home");
  });
});
