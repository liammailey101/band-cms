import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { artistRoles, gigs, media, mediaItemTags, mediaTags, newsPosts, photoGalleries, releases, songs, videoGalleries } from "../db/schema";
import { eq, sql } from "drizzle-orm";
import { setLogSink } from "../observability/log";
import { checkImport, chooseColumns, findImport, guessColumns, runImport, uploadImport } from "./content-imports";
import { IMPORT_TYPES } from "./import-types";
import { importDate, importTime } from "./import-values";

const db = useTestDb({ beforeEach, afterAll });

async function given() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  return { workspace, owner, artist };
}

const csv = (text: string) => Buffer.from(text);
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const GIGS = `Gig date,Venue,Town,Tickets,Status,Support
02/03/1979,Ulster Hall,Belfast,,Sold out,Rudi; Protex
1979-03-10,Barrowland,Glasgow,https://tickets.example/b,,
not a date,The Pound,Belfast,,,
2026-12-10,,Derry,,,
`;

describe("reading people's values", () => {
  it("reads dates the UK way, and times on a 12 or 24 hour clock", () => {
    expect(["2026-12-10", "10/12/2026", "10.12.26", "10 Dec 2026", "10th December 2026", "December 10, 2026", "2026-12-10 20:30"].map((d) => importDate(d))).toEqual(
      Array(7).fill("2026-12-10"),
    );
    expect(importDate("31/02/2026")).toBe("31/02/2026");
    expect(importDate("1980")).toBe("1980");
    expect(importDate("1980", { yearMeans: "first-of-january" })).toBe("1980-01-01");
    expect(["20:30", "8:30pm", "8.30 pm", "20.30", "20:30:00"].map(importTime)).toEqual(Array(5).fill("20:30"));
    expect(importTime("8pm")).toBe("20:00");
    expect(importTime("12am")).toBe("00:00");
    expect(importTime("late")).toBe("late");
  });
});

describe("importing Gigs from a spreadsheet", () => {
  it("guesses columns from the headers, shows which rows will fail and why, then imports the rest as Drafts", async () => {
    const { owner, artist } = await given();
    const logs: string[] = [];
    setLogSink((line) => logs.push(line));
    try {
      const { id } = await uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.csv", bytes: csv(GIGS) });
      const found = await findImport(db, owner, artist.id, id);
      expect(found.columns).toEqual({ date: 0, venue: 1, city: 2, ticketUrl: 3, status: 4, supportActs: 5 });

      const checked = await checkImport(db, owner, artist.id, id);
      expect(checked.ready).toBe(2);
      expect(checked.failing).toEqual([
        { row: 4, problem: expect.stringMatching(/^Date: /) },
        { row: 5, problem: expect.stringMatching(/^Venue: /) },
      ]);
      expect(checked.sample[0].values).toMatchObject({ date: "02/03/1979", venue: "Ulster Hall", status: "Sold out" });
      expect(await db.select().from(gigs)).toHaveLength(0);

      const result = await runImport(db, owner, artist.id, id);
      expect(result).toMatchObject({ rows: 4, created: 2, published: 0, failed: [{ row: 4 }, { row: 5 }] });
      // Once imported, only the result is kept.
      expect((await findImport(db, owner, artist.id, id)).rows).toEqual([]);
      const saved = await db.select().from(gigs).orderBy(gigs.date);
      expect(saved.map((g) => [g.date, g.venue, g.city, g.status, g.publishedAt])).toEqual([
        ["1979-03-02", "Ulster Hall", "Belfast", "sold-out", null],
        ["1979-03-10", "Barrowland", "Glasgow", "on-sale", null],
      ]);
      expect(saved[0].draft?.supportActs).toEqual(["Rudi", "Protex"]);
      await expect(runImport(db, owner, artist.id, id)).rejects.toMatchObject({ code: "import-already-run" });
    } finally {
      setLogSink(null);
    }
    expect(logs.map((l) => JSON.parse(l).event)).toEqual(expect.arrayContaining(["import.uploaded", "import.finished"]));
  });

  it("publishes when asked, but only for Staff who may publish", async () => {
    const { workspace, owner, artist } = await given();
    const contributor = await givenStaff(db, { workspaceId: workspace.id, email: "band@x.test" });
    await db.insert(artistRoles).values({ artistId: artist.id, staffId: contributor.id, role: "contributor" });
    const { id } = await uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.csv", bytes: csv(GIGS) });
    await chooseColumns(db, owner, artist.id, id, form({ "column-date": "0", "column-venue": "1", publish: "publish" }));
    const result = await runImport(db, owner, artist.id, id);
    // Without a town or city they can't be published (#121): they go in as Drafts, each with its reason.
    expect(result).toMatchObject({ created: 2, published: 0, keptAsDraft: [{ row: 2 }, { row: 3 }] });
    expect((await db.select().from(gigs)).every((g) => g.publishedAt === null && g.city === "")).toBe(true);
  });

  it("insists on a column for every required field, and refuses a run twice or for someone without access", async () => {
    const { workspace, owner, artist } = await given();
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
    await db.insert(artistRoles).values({ artistId: artist.id, staffId: designer.id, role: "designer" });
    const { id } = await uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.csv", bytes: csv(GIGS) });
    await expect(chooseColumns(db, owner, artist.id, id, form({ "column-date": "0" }))).rejects.toMatchObject({ code: "import-match-required", field: "column-venue" });
    // Every field still without a column is named at once.
    await expect(chooseColumns(db, owner, artist.id, id, form({}))).rejects.toMatchObject({
      problems: [
        { field: "column-date", code: "import-match-required" },
        { field: "column-venue", code: "import-match-required" },
      ],
    });
    await expect(findImport(db, designer, artist.id, id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(uploadImport(db, designer, artist.id, { contentType: "gig", fileName: "gigs.csv", bytes: csv(GIGS) })).rejects.toMatchObject({ code: "not-permitted" });
    await expect(uploadImport(db, owner, artist.id, { contentType: "fans", fileName: "gigs.csv", bytes: csv(GIGS) })).rejects.toMatchObject({ code: "import-type-invalid" });
    await expect(uploadImport(db, owner, artist.id, { contentType: "", fileName: "", bytes: Buffer.alloc(0) })).rejects.toMatchObject({
      problems: [
        { field: "contentType", code: "import-type-invalid" },
        { field: "file", code: "import-file-missing" },
      ],
    });
    await expect(uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.pdf", bytes: csv(GIGS) })).rejects.toMatchObject({ code: "import-file-unreadable" });
    await expect(uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.csv", bytes: csv("Date,Venue\n") })).rejects.toMatchObject({ code: "import-file-empty" });
  });

  it("catches in the check a URL name typed twice in the file, or a date it can't read", async () => {
    const { owner, artist } = await given();
    const { id } = await uploadImport(db, owner, artist.id, { contentType: "news", fileName: "news.csv", bytes: csv("Title,URL name,Date\nOne,same,\nTwo,same,\nThree,,next Tuesday\n") });
    expect((await checkImport(db, owner, artist.id, id)).failing).toEqual([
      { row: 3, problem: expect.stringMatching(/^URL name: /) },
      { row: 4, problem: expect.stringMatching(/^Date: Use a date such as/) },
    ]);
  });

  it("reads an Excel workbook's dates as dates", async () => {
    const { owner, artist } = await given();
    const bytes = readFileSync(path.join(__dirname, "../../tests/files/gigs.xlsx"));
    const { id } = await uploadImport(db, owner, artist.id, { contentType: "gig", fileName: "gigs.xlsx", bytes });
    await chooseColumns(db, owner, artist.id, id, form({ "column-date": "0", "column-time": "1", "column-venue": "2", "column-city": "3" }));
    const result = await runImport(db, owner, artist.id, id);
    expect(result.created).toBe(4);
    const saved = await db.select().from(gigs).orderBy(gigs.date);
    expect(saved.map((g) => [g.date, g.time, g.venue])).toEqual([
      ["1979-03-02", "20:30", "Ulster Hall"],
      ["1980-11-15", null, "Hammersmith Odeon & Co"],
      ["2026-12-10", "19:00", "Line one\nLine two"],
      ["2027-01-02", null, "Custom date row"],
    ]);
  });
});

describe("importing Releases with track audio (#184)", () => {
  it("links tracks to audio files named after the title, with clip where said", async () => {
    const { owner, artist } = await given();
    const [kicks] = await db
      .insert(media)
      .values([
        { artistId: artist.id, kind: "audio", title: "Teenage Kicks master", filename: "teenage-kicks.wav", contentType: "audio/wav", size: 1 },
        { artistId: artist.id, kind: "image", title: "Sleeve", filename: "sleeve.mp3", contentType: "image/jpeg", size: 1 },
      ])
      .returning();
    const run = async (text: string) => {
      const { id } = await uploadImport(db, owner, artist.id, { contentType: "release", fileName: "x.csv", bytes: csv(text) });
      const found = await findImport(db, owner, artist.id, id);
      const columns = Object.fromEntries(Object.entries(found.columns).map(([key, index]) => [`column-${key}`, String(index)]));
      await chooseColumns(db, owner, artist.id, id, form(columns));
      return runImport(db, owner, artist.id, id);
    };

    expect(
      await run(
        'Title,Year,Tracks\nSingle,1978,"Teenage Kicks | 2:27 | Teenage-Kicks.wav | clip; True Confessions | teenage kicks master; Smarter Than U | Live | 2:00"\nBad,1979,Here Comes The Summer | summer.mp3\nImage,1979,Wrong | sleeve.mp3',
      ),
    ).toMatchObject({
      created: 1,
      failed: [
        { row: 3, problem: expect.stringMatching(/^Tracks: Name each track's audio file/) },
        { row: 4, problem: expect.stringMatching(/^Tracks: Name each track's audio file/) },
      ],
    });
    const [single] = await db.select().from(releases);
    expect(single.draft?.tracks).toEqual([
      { title: "Teenage Kicks", length: "2:27", lyrics: "", audio: { media: kicks.id, part: "clip" } },
      { title: "True Confessions", length: null, lyrics: "", audio: { media: kicks.id, part: "full" } },
      // Parts that read as nothing else stay in the title, as before.
      { title: "Smarter Than U | Live", length: "2:00", lyrics: "" },
    ]);
  });
});

describe("importing every Content type", () => {
  it("has an import for every Content type, each guessing its own labels", () => {
    for (const [type, definition] of Object.entries(IMPORT_TYPES)) {
      const headers = definition.fields.map((f) => f.label);
      expect(Object.keys(guessColumns(definition.fields, headers)), type).toEqual(definition.fields.map((f) => f.key));
    }
  });

  it("imports News posts, Releases and galleries, naming images by their file name", async () => {
    const { owner, artist } = await given();
    await db.insert(media).values([
      { artistId: artist.id, kind: "image", title: "Sleeve", filename: "sleeve.jpg", contentType: "image/jpeg", size: 1, altText: "The sleeve" },
      { artistId: artist.id, kind: "image", title: "Crowd", filename: "crowd.jpg", contentType: "image/jpeg", size: 1 },
    ]);
    // Photos need a tag before anything showing them is published (#121).
    const [tag] = await db.insert(mediaTags).values({ artistId: artist.id, name: "sleeves" }).returning();
    await db.insert(mediaItemTags).select(db.select({ mediaId: media.id, tagId: sql`${tag.id}::uuid`.as("tag_id") }).from(media).where(eq(media.artistId, artist.id)));
    const run = async (contentType: string, text: string, publish = true) => {
      const { id } = await uploadImport(db, owner, artist.id, { contentType, fileName: "x.csv", bytes: csv(text) });
      const found = await findImport(db, owner, artist.id, id);
      const columns = Object.fromEntries(Object.entries(found.columns).map(([key, index]) => [`column-${key}`, String(index)]));
      await chooseColumns(db, owner, artist.id, id, form({ ...columns, ...(publish ? { publish: "publish" } : {}) }));
      return runImport(db, owner, artist.id, id);
    };

    expect(await run("news", "Title,Date,Text,Image,Tags\nReunion,10/12/2026,\"First line\n\nSecond\",sleeve.jpg,\"tour, news\"\nReunion,2026-12-11,More,,\nNo image,2026-12-12,,missing.jpg,")).toMatchObject({
      created: 2,
      published: 1,
      // A post with no cover photo can't be published (#121).
      keptAsDraft: [{ row: 3 }],
      failed: [{ row: 4, problem: expect.stringMatching(/^Cover image: No image with that file name/) }],
    });
    const posts = await db.select().from(newsPosts).orderBy(newsPosts.slug);
    expect(posts.map((p) => p.slug)).toEqual(["reunion", "reunion-2"]);
    expect(posts[0].publishedAt?.toISOString()).toBe("2026-12-10T12:00:00.000Z");
    expect(posts[0].tags).toEqual(["tour", "news"]);

    expect(await run("release", "Title,Type,Year,Artwork,Tracks,Spotify\nThe Undertones,Album,1979,Sleeve,Family Entertainment | 2:28; Girls Don't Like It,https://open.spotify.com/album/x\nBad,Mixtape,1980,,,")).toMatchObject({
      created: 1,
      failed: [{ row: 3, problem: expect.stringMatching(/^Type: /) }],
    });
    const [album] = await db.select().from(releases);
    expect(album).toMatchObject({ releaseDate: "1979-01-01", type: "album", streamingLinks: { spotify: "https://open.spotify.com/album/x" } });
    expect(album.tracks).toEqual([{ title: "Family Entertainment", length: "2:28", lyrics: "" }, { title: "Girls Don't Like It", length: null, lyrics: "" }]);

    // The crowd photo has no alt text yet: the gallery is kept as a Draft, and the import says why.
    expect(await run("photo-gallery", "Title,Date,Photos\nUlster Hall,1979-03-02,sleeve.jpg; crowd.jpg")).toMatchObject({ created: 1, published: 0, keptAsDraft: [{ row: 2 }] });
    expect((await db.select().from(photoGalleries))[0].draft?.photos).toHaveLength(2);

    expect(await run("video-gallery", "Title,Date,Videos\nLive,1979-03-02,https://www.youtube.com/watch?v=dQw4w9WgXcQ https://vimeo.com/76979871", false)).toMatchObject({ created: 1 });
    expect((await db.select().from(videoGalleries))[0].draft?.videos).toHaveLength(2);

    expect(await run("song", "Song,Written by,Lyrics\nJimmy Jimmy,Damian O'Neill,\"Jimmy Jimmy\nJimmy Jimmy\"\n,Nobody,")).toMatchObject({
      created: 1,
      published: 1,
      failed: [{ row: 3, problem: expect.stringMatching(/^Title: /) }],
    });
    expect(await db.select({ title: songs.title, writers: songs.writers, lyrics: songs.lyrics }).from(songs)).toEqual([
      { title: "Jimmy Jimmy", writers: "Damian O'Neill", lyrics: "Jimmy Jimmy\nJimmy Jimmy" },
    ]);
  });
});
