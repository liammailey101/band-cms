import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../../tests/db";
import { givenArtist, givenSite, givenStaff, givenWorkspace } from "../../../tests/fixtures";
import { artists, enquiries, fanStories, fans, media, presaleCodes, pressQuotes } from "../../db/schema";
import { listPressQuotes } from "../../content/press";
import { listFanStories } from "../../fans/fan-stories";
import { listFans } from "../../fans/fan-sign-in";
import { listPresaleCodes } from "../../fans/presale-codes";
import { listEnquiries } from "../../forms/enquiries";
import { listMedia } from "../../media/media";
import { listSitePages } from "../../page-builder/page-builder";
import { listArtistsWithSites } from "../artists";
import { listStaff } from "../staff";

/** Every list besides Content takes the filter bar's settings too: search, its own filters and sort. */
const db = useTestDb({ beforeEach, afterAll });

async function givenOwnerAndArtist() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", name: "Olive Owner", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  return { workspace, owner, artist };
}

/** A Site with its Workspace's owner, who may see everything on it. */
async function givenSiteAndOwner(input: Parameters<typeof givenSite>[1]) {
  const site = await givenSite(db, input);
  const [artist] = await db.select().from(artists).where(eq(artists.id, site.artistId));
  const owner = await givenStaff(db, { workspaceId: artist.workspaceId, email: "o@x.test", isOwner: true });
  return { site, owner };
}

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

describe("lists with the filter bar", () => {
  it("Artists: by name, A to Z or newest first", async () => {
    const { workspace } = await givenOwnerAndArtist();
    await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
    const names = async (filter: Record<string, string>) => (await listArtistsWithSites(db, workspace.id, { filter })).items.map((a) => a.name);
    expect(await names({})).toEqual(["Ash", "The Undertones"]);
    expect(await names({ q: "under" })).toEqual(["The Undertones"]);
    expect(await names({ sort: "newest" })).toEqual(["Ash", "The Undertones"]);
  });

  it("Staff: by name or email, owners or others", async () => {
    const { workspace } = await givenOwnerAndArtist();
    await givenStaff(db, { workspaceId: workspace.id, email: "aaron@x.test", name: "Aaron Editor" });
    const emails = async (filter: Record<string, string>) => (await listStaff(db, workspace.id, { filter })).items.map((s) => s.email);
    expect(await emails({})).toEqual(["owner@x.test", "aaron@x.test"]);
    expect(await emails({ q: "aaron" })).toEqual(["aaron@x.test"]);
    expect(await emails({ q: "OLIVE" })).toEqual(["owner@x.test"]);
    expect(await emails({ kind: "staff" })).toEqual(["aaron@x.test"]);
    expect(await emails({ sort: "name" })).toEqual(["aaron@x.test", "owner@x.test"]);
  });

  it("a Site's Pages: by title or address, and status", async () => {
    const { site, owner } = await givenSiteAndOwner({
      subdomain: "filters",
      pages: [
        { path: "/", title: "Home" },
        { path: "/news", title: "News" },
        { path: "/tour", title: "Tour dates", published: false },
      ],
    });
    const paths = async (filter: Record<string, string>) => (await listSitePages(db, owner, site.id, { only: "pages", filter })).items.map((p) => p.path);
    expect(await paths({})).toEqual(["/", "/news", "/tour"]);
    expect(await paths({ q: "tour" })).toEqual(["/tour"]);
    expect(await paths({ q: "news" })).toEqual(["/news"]);
    expect(await paths({ status: "draft" })).toEqual(["/tour"]);
    expect(await paths({ status: "live" })).toEqual(["/", "/news"]);
    expect(await paths({ sort: "title" })).toEqual(["/", "/news", "/tour"]);
  });

  it("media: by title or file name, type, newest, oldest or A to Z", async () => {
    const { owner, artist } = await givenOwnerAndArtist();
    const item = (title: string, kind: "image" | "video", n: number) => ({ artistId: artist.id, kind, title, filename: `${title.toLowerCase()}.bin`, contentType: "x/y", size: 1, createdAt: day(n) });
    await db.insert(media).values([item("Harp Bar", "image", 1), item("Barrowland", "video", 2), item("Ulster Hall", "image", 3)]);
    const titles = async (filter: Record<string, string>) => (await listMedia(db, owner, artist.id, { filter })).items.map((m) => m.title);
    expect(await titles({})).toEqual(["Ulster Hall", "Barrowland", "Harp Bar"]);
    expect(await titles({ q: "barrowland.bin" })).toEqual(["Barrowland"]);
    expect(await titles({ type: "image" })).toEqual(["Ulster Hall", "Harp Bar"]);
    expect(await titles({ sort: "oldest" })).toEqual(["Harp Bar", "Barrowland", "Ulster Hall"]);
    expect(await titles({ sort: "title" })).toEqual(["Barrowland", "Harp Bar", "Ulster Hall"]);
  });

  it("Fans: by email, newsletter choice, newest, oldest or A to Z", async () => {
    const { owner, artist } = await givenOwnerAndArtist();
    await db.insert(fans).values([
      { artistId: artist.id, email: "zoe@x.test", memberNumber: 1, newsletterOptIn: true, createdAt: day(1) },
      { artistId: artist.id, email: "adam@x.test", memberNumber: 2, newsletterOptIn: false, createdAt: day(2) },
    ]);
    const emails = async (filter: Record<string, string>) => (await listFans(db, owner, artist.id, { filter })).fans.items.map((f) => f.email);
    expect(await emails({})).toEqual(["adam@x.test", "zoe@x.test"]);
    expect(await emails({ q: "ZOE" })).toEqual(["zoe@x.test"]);
    expect(await emails({ newsletter: "yes" })).toEqual(["zoe@x.test"]);
    expect(await emails({ newsletter: "no" })).toEqual(["adam@x.test"]);
    expect(await emails({ sort: "oldest" })).toEqual(["zoe@x.test", "adam@x.test"]);
    expect(await emails({ sort: "email" })).toEqual(["adam@x.test", "zoe@x.test"]);
  });

  it("press quotes: by quote or outlet, newest, oldest or outlet", async () => {
    const { owner, artist } = await givenOwnerAndArtist();
    await db.insert(pressQuotes).values([
      { artistId: artist.id, outlet: "NME", quote: "Perfect pop", date: "1979-01-01" },
      { artistId: artist.id, outlet: "Melody Maker", quote: "Raw and joyful", date: "1980-01-01" },
    ]);
    const outlets = async (filter: Record<string, string>) => (await listPressQuotes(db, owner, artist.id, { filter })).items.map((q) => q.outlet);
    expect(await outlets({})).toEqual(["Melody Maker", "NME"]);
    expect(await outlets({ q: "perfect" })).toEqual(["NME"]);
    expect(await outlets({ sort: "oldest" })).toEqual(["NME", "Melody Maker"]);
    expect(await outlets({ sort: "outlet" })).toEqual(["Melody Maker", "NME"]);
  });

  it("presale codes: by title or code, showing now or ended", async () => {
    const { owner, artist } = await givenOwnerAndArtist();
    await db.insert(presaleCodes).values([
      { artistId: artist.id, title: "Spring tour", code: "SPRING", showUntil: "2000-01-01", createdAt: day(1) },
      { artistId: artist.id, title: "Christmas show", code: "XMAS", showUntil: "2999-01-01", createdAt: day(2) },
      { artistId: artist.id, title: "Club night", code: "CLUB", showUntil: null, createdAt: day(3) },
    ]);
    const titles = async (filter: Record<string, string>) => (await listPresaleCodes(db, owner, artist.id, { filter })).items.map((c) => c.title);
    expect(await titles({})).toEqual(["Club night", "Christmas show", "Spring tour"]);
    expect(await titles({ q: "xmas" })).toEqual(["Christmas show"]);
    expect(await titles({ showing: "now" })).toEqual(["Club night", "Christmas show"]);
    expect(await titles({ showing: "ended" })).toEqual(["Spring tour"]);
    expect(await titles({ sort: "title" })).toEqual(["Christmas show", "Club night", "Spring tour"]);
  });

  it("enquiries and fan stories: by search, status and date", async () => {
    const { site, owner } = await givenSiteAndOwner({ subdomain: "inbox" });
    const enquiry = (formName: string, replyTo: string, emailStatus: "sent" | "failed", n: number) => ({
      artistId: site.artistId,
      siteId: site.id,
      formName,
      sentTo: "band@x.test",
      replyTo,
      answers: [],
      emailStatus,
      createdAt: day(n),
    });
    await db.insert(enquiries).values([enquiry("Booking", "promoter@x.test", "sent", 1), enquiry("Press", "writer@x.test", "failed", 2)]);
    const forms = async (filter: Record<string, string>) => (await listEnquiries(db, owner, site.artistId, { filter })).enquiries.items.map((e) => e.formName);
    expect(await forms({})).toEqual(["Press", "Booking"]);
    expect(await forms({ q: "promoter" })).toEqual(["Booking"]);
    expect(await forms({ email: "failed" })).toEqual(["Press"]);
    expect(await forms({ sort: "oldest" })).toEqual(["Booking", "Press"]);

    const [fan] = await db.insert(fans).values({ artistId: site.artistId, email: "fan@x.test", memberNumber: 1 }).returning();
    await db.insert(fanStories).values([
      { artistId: site.artistId, fanId: fan.id, authorName: "Mary", title: "First gig", body: "…", status: "approved", createdAt: day(1) },
      { artistId: site.artistId, fanId: fan.id, authorName: "Sean", title: "Derry 1978", body: "…", status: "pending", createdAt: day(2) },
    ]);
    const stories = async (filter: Record<string, string>) => (await listFanStories(db, owner, site.artistId, { filter })).stories.items.map((s) => s.title);
    expect(await stories({})).toEqual(["Derry 1978", "First gig"]);
    expect(await stories({ q: "mary" })).toEqual(["First gig"]);
    expect(await stories({ status: "pending" })).toEqual(["Derry 1978"]);
    expect(await stories({ sort: "oldest" })).toEqual(["First gig", "Derry 1978"]);
  });
});
