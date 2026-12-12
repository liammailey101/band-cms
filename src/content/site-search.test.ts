import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { artistProfiles, gigs, lineupMembers, newsPosts, photoGalleries, releases, songs, videoGalleries } from "../db/schema";
import { excerptParts, searchArtistContent, searchArtistProfile } from "./site-search";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");
const ALL = ["news", "gig", "release", "photo-gallery", "video-gallery", "song"] as const;
const published = new Date("2026-01-01T12:00:00Z");

async function givenArtists() {
  const workspace = await givenWorkspace(db);
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Stiff Little Fingers" });
  return { artist, other };
}

const search = (artistId: string, query: string, options: Partial<Parameters<typeof searchArtistContent>[3]> = {}) =>
  searchArtistContent(db, artistId, query, { types: [...ALL], now, limit: 10, offset: 0, ...options });

describe("site search", () => {
  it("finds the Artist's live Content of every kind, by any of its text, best match first", async () => {
    const { artist } = await givenArtists();
    await db.insert(newsPosts).values([
      { artistId: artist.id, slug: "derry-show", title: "Derry homecoming show", summary: "A night at the Guildhall.", body: [{ type: "paragraph", text: "Touring again next spring." }], publishedAt: published },
      { artistId: artist.id, slug: "draft", title: "Derry draft", summary: "", publishedAt: null },
      { artistId: artist.id, slug: "later", title: "Derry later", summary: "", publishedAt: new Date("2027-01-01T12:00:00Z") },
    ]);
    await db.insert(gigs).values({ artistId: artist.id, slug: "guildhall-1979", date: "1979-05-05", venue: "Guildhall", city: "Derry", setList: ["Teenage Kicks"], publishedAt: published });
    await db.insert(releases).values({
      artistId: artist.id,
      slug: "teenage-kicks",
      title: "Teenage Kicks",
      type: "ep",
      releaseDate: "1978-09-01",
      tracks: [{ title: "Smarter Than U", length: null, lyrics: "" }],
      publishedAt: published,
    } as typeof releases.$inferInsert);
    await db.insert(photoGalleries).values({ artistId: artist.id, slug: "derry-photos", title: "Live photos", date: "2025-06-01", photos: [{ media: crypto.randomUUID(), caption: "Encore in Derry", credit: "" }], publishedAt: published });
    await db.insert(videoGalleries).values({ artistId: artist.id, slug: "videos", title: "Videos", date: "2025-06-02", description: "Filmed in Derry.", publishedAt: published });
    await db.insert(songs).values({ artistId: artist.id, slug: "jimmy-jimmy", title: "Jimmy Jimmy", writers: "Damian O'Neill", lyrics: "Jimmy Jimmy\nWalking down the Derry road", publishedAt: published });
    await db.insert(songs).values({ artistId: artist.id, slug: "draft-song", title: "Derry draft song", publishedAt: null });

    const derry = await search(artist.id, "derry");
    expect(derry.total).toBe(5);
    // A title match ranks above a match in the text.
    expect(derry.hits[0]).toMatchObject({ type: "news", slug: "derry-show", title: "Derry homecoming show" });
    expect(derry.hits.map((h) => h.type).sort()).toEqual(["gig", "news", "photo-gallery", "song", "video-gallery"]);
    // Songs have no date: they come after dated matches of the same rank, and say so.
    expect(derry.hits.find((h) => h.type === "song")).toMatchObject({ slug: "jimmy-jimmy", date: null });
    expect((await search(artist.id, "o'neill")).hits.map((h) => h.slug)).toEqual(["jimmy-jimmy"]);

    // English word forms: "tour" finds "Touring"; set lists and tracklists are searched.
    expect((await search(artist.id, "tour")).hits.map((h) => h.slug)).toEqual(["derry-show"]);
    expect((await search(artist.id, "teenage kicks")).hits.map((h) => h.slug).sort()).toEqual(["guildhall-1979", "teenage-kicks"]);
    expect((await search(artist.id, "smarter")).hits.map((h) => h.slug)).toEqual(["teenage-kicks"]);
    expect((await search(artist.id, "derry", { types: ["gig"] })).hits.map((h) => h.slug)).toEqual(["guildhall-1979"]);
  });

  it("searches and shows a link in rich text by its words, never its address", async () => {
    const { artist } = await givenArtists();
    await db.insert(newsPosts).values({
      artistId: artist.id,
      slug: "tickets",
      title: "Tickets",
      summary: "",
      body: [{ type: "paragraph", text: "Buy from [the Ulster Hall box office](https://ulsterhall.example/tickets) today." }],
      publishedAt: published,
    });
    const [hit] = (await search(artist.id, "office")).hits;
    expect(hit).toMatchObject({ slug: "tickets" });
    expect(excerptParts(hit.excerpt).map((p) => p.text).join("")).toContain("the Ulster Hall box office today");
    expect((await search(artist.id, "ulsterhall")).total).toBe(0);
  });

  it("searches list items and quotes, and shows bold words without their marks", async () => {
    const { artist } = await givenArtists();
    await db.insert(newsPosts).values({
      artistId: artist.id,
      slug: "setlist",
      title: "Setlist",
      summary: "",
      body: [
        { type: "list", ordered: true, items: ["Jimmy Jimmy", "**Here Comes the Summer**"] },
        { type: "quote", text: "Best gig of the decade" },
      ],
      publishedAt: published,
    });
    const [hit] = (await search(artist.id, "summer")).hits;
    expect(hit).toMatchObject({ slug: "setlist" });
    expect(excerptParts(hit.excerpt).map((p) => p.text).join("")).toContain("Here Comes the Summer");
    expect(excerptParts(hit.excerpt).map((p) => p.text).join("")).not.toContain("**");
    expect((await search(artist.id, "decade")).hits.map((h) => h.slug)).toEqual(["setlist"]);
  });

  it("shows italic words and escaped marks as they read", async () => {
    const { artist } = await givenArtists();
    await db.insert(newsPosts).values({
      artistId: artist.id,
      slug: "italic",
      title: "Italic",
      summary: "",
      body: [{ type: "paragraph", text: "The _Teenage Kicks_ single, 2 \\* 3 and file_name kept" }],
      publishedAt: published,
    });
    const [hit] = (await search(artist.id, "teenage")).hits;
    expect(excerptParts(hit.excerpt).map((p) => p.text).join("")).toContain("Teenage Kicks single, 2 * 3 and file_name kept");
  });

  it("finds only this Artist's Content", async () => {
    const { artist, other } = await givenArtists();
    await db.insert(gigs).values([
      { artistId: artist.id, slug: "a", date: "1979-05-05", venue: "Ulster Hall", publishedAt: published },
      { artistId: other.id, slug: "b", date: "1979-05-06", venue: "Ulster Hall", publishedAt: published },
    ]);
    expect((await search(artist.id, "ulster")).hits.map((h) => h.slug)).toEqual(["a"]);
  });

  it("marks the matched words in an excerpt, and treats what was typed as words, never as markup or operators to fail on", async () => {
    const { artist } = await givenArtists();
    await db.insert(videoGalleries).values({ artistId: artist.id, slug: "v", title: "Videos", date: "2025-06-02", description: "Filmed in Derry & Belfast at night.", publishedAt: published });
    const [hit] = (await search(artist.id, "derry")).hits;
    expect(excerptParts(hit.excerpt)).toEqual([
      { text: "Filmed in ", match: false },
      { text: "Derry", match: true },
      { text: " & Belfast at night", match: false },
    ]);
    for (const odd of ["", "   ", "the", "'); drop table gigs; --", "!!! & | :*", "\"unclosed"]) {
      await expect(search(artist.id, odd)).resolves.toMatchObject({ total: expect.any(Number) });
    }
    expect((await search(artist.id, "the")).total).toBe(0);
  });

  it("pages through an archive of 1,000+ Gigs quickly", async () => {
    const { artist } = await givenArtists();
    const rows = Array.from({ length: 1200 }, (_, i) => ({
      artistId: artist.id,
      slug: `gig-${i}`,
      date: `${1978 + (i % 40)}-0${1 + (i % 9)}-1${i % 10}`,
      venue: i % 3 === 0 ? "Ulster Hall" : `Venue ${i}`,
      city: i % 3 === 0 ? "Belfast" : "London",
      setList: ["Teenage Kicks", "Jimmy Jimmy", "My Perfect Cousin"],
      supportActs: ["The Outcasts"],
      publishedAt: published,
    }));
    for (let i = 0; i < rows.length; i += 400) await db.insert(gigs).values(rows.slice(i, i + 400));

    const started = performance.now();
    const page = await search(artist.id, "ulster hall belfast", { limit: 20, offset: 40 });
    const took = performance.now() - started;
    expect(page.total).toBe(400);
    expect(page.hits).toHaveLength(20);
    expect(page.hits.every((h) => h.title === "Ulster Hall, Belfast")).toBe(true);
    // Generous, so a slow CI machine doesn't fail it; locally this takes well under 100ms.
    expect(took).toBeLessThan(5000);
    // Past the last page: nothing, but still the count.
    expect(await search(artist.id, "ulster", { limit: 20, offset: 400 })).toEqual({ hits: [], total: 400 });
  });

  it("matches the Artist by name, bio or Line-up", async () => {
    const { artist } = await givenArtists();
    await db.insert(artistProfiles).values({ artistId: artist.id, shortBio: "Punk legends from Derry.", genre: "Punk" });
    await db.insert(lineupMembers).values({ artistId: artist.id, name: "Feargal Sharkey", role: "Vocals", position: 0 });
    expect(await searchArtistProfile(db, artist.id, "undertones")).toMatchObject({ name: "The Undertones" });
    expect(await searchArtistProfile(db, artist.id, "sharkey")).toMatchObject({ name: "The Undertones" });
    expect(await searchArtistProfile(db, artist.id, "legend")).not.toBeNull();
    expect(await searchArtistProfile(db, artist.id, "disco")).toBeNull();
  });
});
