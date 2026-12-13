import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { readZip, streamBytes } from "../../tests/zip";
import { artistProfiles, artistRoles, gigs, lineupMembers, newsPosts, photoGalleries, pressQuotes, releases, songs, videoGalleries } from "../db/schema";
import { uploadMedia } from "../media/media";
import { diskStorage, type MediaStorage } from "../media/storage";
import { setLogSink } from "../observability/log";
import { exportArtist } from "./artist-export";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
let workspaceId: string;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-export-")));
  workspaceId = (await givenWorkspace(db)).id;
});

async function photo(name: string) {
  const bytes = await sharp({ create: { width: 320, height: 200, channels: 3, background: "#336699" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

async function givenContent(artistId: string, owner: { id: string; workspaceId: string; isOwner: boolean }) {
  const image = await uploadMedia(db, owner, artistId, await photo("Live at the Ulster Hall.jpg"), { storage });
  await db.insert(newsPosts).values({ artistId, slug: "tour", title: "Tour announced", coverImage: image.id });
  await db.insert(gigs).values({ artistId, slug: "ulster-hall", date: "1979-05-01", venue: "Ulster Hall", city: "Belfast" });
  await db.insert(releases).values({ artistId, slug: "first-album", title: "The Undertones", releaseDate: "1979-05-13", artwork: image.id });
  await db.insert(photoGalleries).values({ artistId, slug: "belfast", title: "Belfast", date: "1979-05-01" });
  await db.insert(videoGalleries).values({ artistId, slug: "tv", title: "On TV", date: "1979-01-01" });
  await db.insert(songs).values({ artistId, slug: "jimmy-jimmy", title: "Jimmy Jimmy", lyrics: "Jimmy Jimmy" });
  await db.insert(artistProfiles).values({ artistId, shortBio: "Derry band." });
  await db.insert(lineupMembers).values({ artistId, name: "Feargal", position: 0 });
  await db.insert(pressQuotes).values({ artistId, outlet: "NME", quote: "Teenage kicks." });
  return image;
}

describe("exportArtist", () => {
  it("gives a Workspace owner an archive of every Content type as JSON plus the Artist's media files, and nothing of other Artists", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
    const other = await givenArtist(db, { workspaceId, name: "Other Band" });
    const image = await givenContent(artist.id, owner);
    await db.insert(gigs).values({ artistId: other.id, slug: "elsewhere", date: "2001-01-01", venue: "Elsewhere" });

    const exported = await exportArtist(db, owner, artist.id, { storage });
    expect(exported.filename).toMatch(/^the-undertones-export-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = readZip(await streamBytes(exported.stream));

    const json = (name: string) => JSON.parse(files.get(name)!.toString("utf8"));
    expect(json("artist.json")).toMatchObject({ name: "The Undertones", format: 1 });
    expect(json("content/news-posts.json")).toMatchObject([{ slug: "tour", title: "Tour announced", coverImage: image.id }]);
    expect(json("content/gigs.json")).toMatchObject([{ slug: "ulster-hall", venue: "Ulster Hall" }]);
    expect(json("content/releases.json")).toMatchObject([{ slug: "first-album" }]);
    expect(json("content/photo-galleries.json")).toMatchObject([{ slug: "belfast" }]);
    expect(json("content/video-galleries.json")).toMatchObject([{ slug: "tv" }]);
    expect(json("content/songs.json")).toMatchObject([{ slug: "jimmy-jimmy", lyrics: "Jimmy Jimmy" }]);
    expect(json("content/profile.json")).toMatchObject({ shortBio: "Derry band." });
    expect(json("content/line-up.json")).toMatchObject([{ name: "Feargal" }]);
    expect(json("content/press-quotes.json")).toMatchObject([{ outlet: "NME" }]);
    const mediaList = json("media.json");
    expect(mediaList).toMatchObject([{ id: image.id, title: "Live at the Ulster Hall", file: `media/${image.id}/Live at the Ulster Hall.jpg` }]);
    expect(files.get(mediaList[0].file)).toEqual(Buffer.from((await storage.get(`${artist.id}/${image.id}/original`))!));
    expect(files.has("README.txt")).toBe(true);

    // Nothing of the other Artist, and no internal Staff ids.
    expect(JSON.stringify(json("content/gigs.json"))).not.toContain("Elsewhere");
    expect(json("content/news-posts.json")[0]).not.toHaveProperty("createdBy");
    expect(json("content/news-posts.json")[0]).not.toHaveProperty("artistId");
  });

  it("keeps each release track's link to its audio file, whose original is in the archive (#184)", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
    const kicks = await uploadMedia(db, owner, artist.id, new File([new TextEncoder().encode("ID3\x04\x00 kicks")], "Teenage Kicks.mp3"), { storage });
    const audio = { media: kicks.id, part: "clip" as const };
    await db.insert(releases).values({ artistId: artist.id, slug: "single", title: "Teenage Kicks", releaseDate: "1978-09-01", tracks: [{ title: "Teenage Kicks", length: "2:27", lyrics: "", audio }] });

    const files = readZip(await streamBytes((await exportArtist(db, owner, artist.id, { storage })).stream));
    const json = (name: string) => JSON.parse(files.get(name)!.toString("utf8"));
    expect(json("content/releases.json")[0].tracks).toEqual([{ title: "Teenage Kicks", length: "2:27", lyrics: "", audio }]);
    const [file] = json("media.json");
    expect(file).toMatchObject({ id: kicks.id, kind: "audio", file: `media/${kicks.id}/Teenage Kicks.mp3` });
    expect(file).not.toHaveProperty("webCopy");
    expect(files.get(file.file)?.toString()).toBe("ID3\x04\x00 kicks");
  });

  it("is for Workspace owners only", async () => {
    const editor = await givenStaff(db, { workspaceId, email: "editor@example.com" });
    const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: artist.id, role: "editor" });
    await expect(exportArtist(db, editor, artist.id, { storage })).rejects.toMatchObject({ code: "not-permitted" });

    const elsewhere = await givenStaff(db, { workspaceId: (await givenWorkspace(db)).id, email: "owner@example.com", isOwner: true });
    await expect(exportArtist(db, elsewhere, artist.id, { storage })).rejects.toMatchObject({ code: "artist-not-found" });
  });

  it("reads a large Artist's media only as fast as the download takes it, stops when the download is cancelled, and logs it", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
    for (let i = 0; i < 12; i++) await uploadMedia(db, owner, artist.id, await photo(`photo ${i}.jpg`), { storage });

    let reads = 0;
    const counted: MediaStorage = { ...storage, get: async (key) => ((reads += 1), storage.get(key)) };
    const lines: string[] = [];
    setLogSink((line) => lines.push(line));
    try {
      const whole = readZip(await streamBytes((await exportArtist(db, owner, artist.id, { storage: counted })).stream));
      expect([...whole.keys()].filter((name) => name.startsWith("media/"))).toHaveLength(12);
      expect(reads).toBe(12);

      reads = 0;
      const reader = (await exportArtist(db, owner, artist.id, { storage: counted })).stream.getReader();
      for (let i = 0; i < 30; i++) await reader.read();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const readBeforeCancel = reads;
      expect(readBeforeCancel).toBeLessThan(12);
      await reader.cancel();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(reads).toBe(readBeforeCancel);
    } finally {
      setLogSink(null);
    }
    const events = lines.map((line) => JSON.parse(line));
    expect(events).toContainEqual(expect.objectContaining({ event: "artist.exported", artistId: artist.id, staffId: owner.id, mediaFiles: 12, missingFiles: 0 }));
    expect(events).toContainEqual(expect.objectContaining({ event: "artist.export.stopped", artistId: artist.id, mediaFiles: 12 }));
  });

  it("lists media files missing from storage in the archive instead of failing", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
    const item = await uploadMedia(db, owner, artist.id, await photo("gone.jpg"), { storage });
    await storage.deleteFolder(`${artist.id}/${item.id}`);
    const files = readZip(await streamBytes((await exportArtist(db, owner, artist.id, { storage })).stream));
    expect(JSON.parse(files.get("missing-files.json")!.toString("utf8"))).toMatchObject({ ids: [item.id] });
  });
});
