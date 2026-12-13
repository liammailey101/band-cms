import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { lineupMembers, newsPosts, photoGalleries, releases, videoGalleries } from "../db/schema";
import { describerFromLooks, handOutPhotos } from "./hand-describer";
import { findMedia, uploadMedia } from "./media";
import { tagsOfMedia } from "./media-tags";
import { diskStorage, type MediaStorage } from "./storage";
import { applyTagSuggestions, groupByFirstTag, listTagSuggestions, suggestMediaTags, type PhotoDescriber } from "./tag-suggestions";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-suggest-")));
});

async function photo(name: string) {
  const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#884422" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}
const video = (name: string) => new File([new Uint8Array(Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00", "latin1"))], name, { type: "video/mp4" });

async function givenLibrary() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  // Migrated media arrives untagged, as programs may add it.
  const add = async (file: File) => uploadMedia(db, editor, artist.id, file, { storage });
  const stage = await add(await photo("stage.jpg"));
  const cover = await add(await photo("cover.jpg"));
  const member = await add(await photo("feargal.jpg"));
  const sleeve = await add(await photo("sleeve.jpg"));
  const loose = await add(await photo("loose.jpg"));
  const clip = await add(video("clip.mp4"));
  const done = await uploadMedia(db, editor, artist.id, await photo("tagged.jpg"), { storage, tags: { names: ["press"], createSimilar: false } });
  await db.insert(photoGalleries).values({
    artistId: artist.id,
    slug: "ulster-hall",
    title: "Live at the Ulster Hall",
    date: "1979-05-01",
    photos: [{ media: stage.id, caption: "", credit: "" }],
  });
  await db.insert(videoGalleries).values({
    artistId: artist.id,
    slug: "tv",
    title: "Top of the Pops",
    date: "1980-03-01",
    videos: [{ source: "upload", ref: clip.id, title: "", description: "", captions: null }],
  });
  await db.insert(newsPosts).values({ artistId: artist.id, slug: "tour", title: "Tour announced", coverImage: cover.id });
  await db.insert(lineupMembers).values({ artistId: artist.id, name: "Feargal", position: 0, photo: member.id });
  await db.insert(releases).values({ artistId: artist.id, slug: "first", title: "The Undertones", releaseDate: "1979-05-13", artwork: sleeve.id });
  return { editor, artist, stage, cover, member, sleeve, loose, clip, done };
}

/** Looks at nothing: says each photo is backstage. */
const fakeDescriber = (seen: string[] = []): PhotoDescriber => ({
  async describe({ mediaId }) {
    seen.push(mediaId);
    return { tags: ["Backstage"], altText: "The band in a small room" };
  },
});

describe("suggesting tags for untagged media", () => {
  it("suggests tags from where each photo or video is used, and from looking at each photo", async () => {
    const { editor, artist, stage, cover, member, sleeve, loose, clip, done } = await givenLibrary();
    const result = await suggestMediaTags(db, artist.id, { describer: fakeDescriber(), storage });
    expect(result).toEqual({ suggested: 6, looked: 5 });

    const byId = new Map((await listTagSuggestions(db, editor, artist.id)).map((one) => [one.item.id, one]));
    expect(byId.get(stage.id)?.tags).toEqual(["live", "1979", "backstage"]);
    expect(byId.get(clip.id)?.tags).toEqual(["1980"]);
    expect(byId.get(cover.id)?.tags).toEqual(["news", "backstage"]);
    expect(byId.get(member.id)?.tags).toEqual(["band members", "backstage"]);
    expect(byId.get(sleeve.id)?.tags).toEqual(["artwork", "backstage"]);
    expect(byId.get(loose.id)?.tags).toEqual(["backstage"]);
    expect(byId.get(stage.id)?.altText).toBe("The band in a small room");
    // Already tagged: left alone.
    expect(byId.has(done.id)).toBe(false);
  });

  it("gives every item at least one tag even without looking at photos", async () => {
    const { editor, artist, loose, clip } = await givenLibrary();
    await suggestMediaTags(db, artist.id, { storage });
    const byId = new Map((await listTagSuggestions(db, editor, artist.id)).map((one) => [one.item.id, one]));
    expect(byId.get(loose.id)?.tags).toEqual(["archive"]);
    expect(byId.get(clip.id)?.tags).toEqual(["1980"]);
    expect([...byId.values()].every((one) => one.tags.length > 0)).toBe(true);
  });

  it("can run again without looking at a photo twice or losing what it saw", async () => {
    const { editor, artist, stage } = await givenLibrary();
    const seen: string[] = [];
    await suggestMediaTags(db, artist.id, { describer: fakeDescriber(seen), storage });
    const again = await suggestMediaTags(db, artist.id, { describer: fakeDescriber(seen), storage });
    expect(again).toEqual({ suggested: 6, looked: 0 });
    expect(seen.filter((id) => id === stage.id)).toHaveLength(1);
    expect((await listTagSuggestions(db, editor, artist.id)).find((one) => one.item.id === stage.id)?.tags).toContain("backstage");
  });

  it("hands the photos out to be looked at by hand, then takes back what was seen", async () => {
    const { editor, artist, stage, loose, clip } = await givenLibrary();
    const dir = await mkdtemp(path.join(tmpdir(), "bandcms-look-"));
    const handOut = handOutPhotos(dir);
    expect(await suggestMediaTags(db, artist.id, { describer: handOut, storage })).toEqual({ suggested: 6, looked: 0 });
    // One small copy per photo (not the video), named by its id, with what is known about it.
    expect((await readdir(dir)).sort()).toEqual(handOut.handedOut().map((one) => `${one.mediaId}.webp`).sort());
    expect(handOut.handedOut()).toHaveLength(5);
    expect(handOut.handedOut().some((one) => one.mediaId === clip.id)).toBe(false);
    const forStage = handOut.handedOut().find((one) => one.mediaId === stage.id)!;
    expect(forStage.context).toEqual(["live", "1979"]);
    expect(forStage.knownTags).toContain("on stage");

    // Looked at one so far: that one is taken, the others wait for the next run.
    const looks = describerFromLooks({ [stage.id]: { tags: ["On Stage", "Feargal"], altText: "A singer at a microphone" } });
    expect(await suggestMediaTags(db, artist.id, { describer: looks, storage })).toEqual({ suggested: 6, looked: 1 });
    const byId = new Map((await listTagSuggestions(db, editor, artist.id)).map((one) => [one.item.id, one]));
    // Only known tags are kept: a name is dropped.
    expect(byId.get(stage.id)?.tags).toEqual(["live", "1979", "on stage"]);
    expect(byId.get(stage.id)?.altText).toBe("A singer at a microphone");
    // A placeholder with nothing in it isn't a look: the photo still waits.
    const placeholder = describerFromLooks({ [loose.id]: { tags: [], altText: null } });
    expect(await suggestMediaTags(db, artist.id, { describer: placeholder, storage })).toEqual({ suggested: 6, looked: 0 });
    const later = describerFromLooks({ [loose.id]: { tags: ["poster"] } });
    expect(await suggestMediaTags(db, artist.id, { describer: later, storage })).toEqual({ suggested: 6, looked: 1 });
  });

  it("refuses a looks file that isn't tags and alt text by photo id", () => {
    expect(() => describerFromLooks({ "not-an-id": { tags: "promo" } })).toThrow();
  });

  it("saves nothing until applied, then tags the chosen items and fills in missing alt text", async () => {
    const { editor, artist, stage, loose, clip } = await givenLibrary();
    await suggestMediaTags(db, artist.id, { describer: fakeDescriber(), storage });
    expect((await tagsOfMedia(db, [stage.id])).size).toBe(0);

    const applied = await applyTagSuggestions(db, editor, artist.id, [
      { mediaId: stage.id, tags: ["live", "1979"], altText: "The band on stage" },
      { mediaId: clip.id, tags: ["1980", "tv"], altText: null },
    ]);
    expect(applied).toBe(2);
    expect((await tagsOfMedia(db, [stage.id])).get(stage.id)).toEqual(["1979", "live"]);
    expect((await tagsOfMedia(db, [clip.id])).get(clip.id)).toEqual(["1980", "tv"]);
    expect((await findMedia(db, editor, artist.id, stage.id)).altText).toBe("The band on stage");
    // Applied ones leave the list; the rest wait.
    const left = (await listTagSuggestions(db, editor, artist.id)).map((one) => one.item.id);
    expect(left).toContain(loose.id);
    expect(left).not.toContain(stage.id);
    // A second run doesn't bring applied items back.
    await suggestMediaTags(db, artist.id, { storage });
    expect((await listTagSuggestions(db, editor, artist.id)).map((one) => one.item.id)).not.toContain(stage.id);
  });

  it("refuses an applied photo with no tags, and keeps alt text someone already wrote", async () => {
    const { editor, artist, stage, loose } = await givenLibrary();
    await suggestMediaTags(db, artist.id, { describer: fakeDescriber(), storage });
    await expect(applyTagSuggestions(db, editor, artist.id, [{ mediaId: loose.id, tags: [], altText: null }])).rejects.toMatchObject({ code: "tags-missing", detail: loose.id });
    const { updateMedia } = await import("./media");
    await updateMedia(db, editor, artist.id, stage.id, { title: "Stage", altText: "Written by hand", decorative: false });
    await applyTagSuggestions(db, editor, artist.id, [{ mediaId: stage.id, tags: ["live"], altText: "Suggested" }]);
    expect((await findMedia(db, editor, artist.id, stage.id)).altText).toBe("Written by hand");
  });

  it("groups suggestions by their first tag, biggest group first", () => {
    const groups = groupByFirstTag([{ tags: ["news"] }, { tags: ["live", "1979"] }, { tags: ["live"] }]);
    expect(groups.map(([tag, items]) => [tag, items.length])).toEqual([["live", 2], ["news", 1]]);
  });

  it("keeps only known tags from looking, and doesn't send a declined photo again", async () => {
    const { editor, artist, loose } = await givenLibrary();
    const seen: string[] = [];
    const describer: PhotoDescriber = {
      async describe({ mediaId }) {
        seen.push(mediaId);
        if (mediaId === loose.id) return { tags: [], altText: null };
        return { tags: ["Feargal Sharkey", "crowds", "promo"], altText: null };
      },
    };
    await suggestMediaTags(db, artist.id, { describer, storage });
    const cover = (await listTagSuggestions(db, editor, artist.id)).find((one) => one.tags[0] === "news");
    expect(cover?.tags).toEqual(["news", "crowd", "promo"]);
    seen.length = 0;
    await suggestMediaTags(db, artist.id, { describer, storage });
    expect(seen).toEqual([]);
  });

  it("changes nothing when the same choices are sent again, or for an item already tagged", async () => {
    const { editor, artist, stage, done } = await givenLibrary();
    await suggestMediaTags(db, artist.id, { storage });
    expect(await applyTagSuggestions(db, editor, artist.id, [{ mediaId: stage.id, tags: ["live"], altText: null }])).toBe(1);
    const { retagMedia } = await import("./media");
    await retagMedia(db, editor, artist.id, stage.id, { add: ["promo"] });
    expect(await applyTagSuggestions(db, editor, artist.id, [{ mediaId: stage.id, tags: ["live"], altText: null }, { mediaId: done.id, tags: ["x"], altText: null }])).toBe(0);
    expect((await tagsOfMedia(db, [stage.id])).get(stage.id)).toEqual(["live", "promo"]);
    expect((await tagsOfMedia(db, [done.id])).get(done.id)).toEqual(["press"]);
  });
});
