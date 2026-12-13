import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { eq } from "drizzle-orm";
import { whatStopsOnStandard } from "../billing/plan";
import { analyticsSalts, artistRoles, sites, type ArtistRole } from "../db/schema";
import { dropKeptSalt, recordPageView } from "./counting";
import { readDayRange, siteAnalytics } from "./reports";

const db = useTestDb({ beforeEach, afterAll });
beforeEach(async () => {
  await db.delete(analyticsSalts);
  dropKeptSalt();
});

const now = new Date("2026-12-10T15:00:00Z");
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("readDayRange", () => {
  it("is the last 28 days, today included, unless asked", () => {
    expect(readDayRange({}, now)).toEqual({ from: "2026-11-13", to: "2026-12-10" });
    expect(readDayRange({ days: "7" }, now)).toEqual({ from: "2026-12-04", to: "2026-12-10" });
    expect(readDayRange({ days: "3" }, now)).toEqual({ from: "2026-11-13", to: "2026-12-10" });
  });

  it("takes from and to dates, turned round if backwards, ending no later than today", () => {
    expect(readDayRange({ from: "2026-01-01", to: "2026-01-31" }, now)).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(readDayRange({ from: "2026-01-31", to: "2026-01-01" }, now)).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(readDayRange({ from: "2026-12-01", to: "2027-03-01" }, now)).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  });

  it("ignores dates that aren't real and keeps a range to two years", () => {
    expect(readDayRange({ from: "2026-02-30", to: "2026-03-01" }, now)).toEqual({ from: "2026-11-13", to: "2026-12-10" });
    expect(readDayRange({ from: "2010-01-01", to: "2026-12-10" }, now)).toEqual({ from: "2024-12-10", to: "2026-12-10" });
  });
});

describe("siteAnalytics", () => {
  async function aSite() {
    const workspace = await givenWorkspace(db);
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
    const site = await createSite(db, workspace.id, artist.id, { name: "The Undertones", subdomain: "undertones" });
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    const withRole = async (role: ArtistRole) => {
      const person = await givenStaff(db, { workspaceId: workspace.id, email: `${role}@x.test` });
      await db.insert(artistRoles).values({ artistId: artist.id, staffId: person.id, role });
      return person;
    };
    const view = (path: string, at: Date, extra: { ip?: string; referrer?: string } = {}) =>
      recordPageView(db, { siteId: site.id, path, ip: extra.ip ?? "203.0.113.9", userAgent: FIREFOX, referrer: extra.referrer ?? null, host: "undertones.example.com" }, at);
    return { workspace, site, owner, withRole, view };
  }

  it("gives every day of the range with totals, top pages and other websites", async () => {
    const { site, owner, view } = await aSite();
    await view("/", new Date("2026-12-08T10:00:00Z"), { referrer: "https://www.instagram.com/" });
    await view("/news", new Date("2026-12-08T11:00:00Z"));
    await view("/news", new Date("2026-12-10T09:00:00Z"), { ip: "198.51.100.1", referrer: "https://www.instagram.com/" });
    await view("/", new Date("2026-11-01T09:00:00Z"));

    const report = await siteAnalytics(db, owner, site.id, { from: "2026-12-07", to: "2026-12-10" });

    expect(report.days).toEqual([
      { day: "2026-12-07", pageViews: 0, visitors: 0 },
      { day: "2026-12-08", pageViews: 2, visitors: 1 },
      { day: "2026-12-09", pageViews: 0, visitors: 0 },
      { day: "2026-12-10", pageViews: 1, visitors: 1 },
    ]);
    expect(report.totals).toEqual({ pageViews: 3, visitors: 2 });
    expect(report.pages).toEqual([
      { path: "/news", views: 2 },
      { path: "/", views: 1 },
    ]);
    expect(report.referrers).toEqual([{ source: "instagram.com", views: 2 }]);
  });

  it("says whether visits are counted now: only while the Site has Plus, which lists it in what stops on Standard", async () => {
    const { site, owner } = await aSite();
    const range = { from: "2026-12-10", to: "2026-12-10" };
    expect((await siteAnalytics(db, owner, site.id, range)).counting).toBe(false);
    await db.update(sites).set({ plan: "plus" }).where(eq(sites.id, site.id));
    expect((await siteAnalytics(db, owner, site.id, range)).counting).toBe(true);
    expect(await whatStopsOnStandard(db, site.id)).toContainEqual({ feature: "Site analytics", stops: [expect.stringContaining("stop being counted")] });
    await db.update(sites).set({ plan: "standard" }).where(eq(sites.id, site.id));
    expect((await whatStopsOnStandard(db, site.id)).map((entry) => entry.feature)).not.toContain("Site analytics");
  });

  it("is for owners, Editors and Designers, not contributors nor other Workspaces", async () => {
    const { site, withRole } = await aSite();
    const range = { from: "2026-12-10", to: "2026-12-10" };
    await expect(siteAnalytics(db, await withRole("editor"), site.id, range)).resolves.toBeTruthy();
    await expect(siteAnalytics(db, await withRole("designer"), site.id, range)).resolves.toBeTruthy();
    await expect(siteAnalytics(db, await withRole("contributor"), site.id, range)).rejects.toThrow();

    const other = await givenWorkspace(db);
    const stranger = await givenStaff(db, { workspaceId: other.id, email: "owner@other.test", isOwner: true });
    await expect(siteAnalytics(db, stranger, site.id, range)).rejects.toMatchObject({ code: "site-not-found" });
  });
});
