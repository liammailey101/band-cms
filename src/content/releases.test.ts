import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { mediaWithUsage, updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import {
  createRelease,
  deleteRelease,
  discardReleaseDraft,
  editableRelease,
  listReleases,
  publishRelease,
  saveReleaseDraft,
  unpublishRelease,
  type ReleaseDraftInput,
} from "./releases";
import { discography, latestRelease, liveRelease, nextRelease } from "./releases-public";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { editor, designer, artist, otherArtist };
}

const form = (input: Partial<ReleaseDraftInput> = {}): ReleaseDraftInput => ({
  title: "The Undertones",
  slug: "",
  type: "album",
  releaseDate: "1979-05-13",
  label: "Sire",
  artwork: "",
  tracks: [
    { title: "Family Entertainment", length: "2:31", lyrics: "" },
    { title: "", length: "", lyrics: "" },
    { title: " Teenage Kicks ", length: "2:27", lyrics: "Are teenage dreams so hard to beat?\r\nEvery time she walks down the street" },
  ],
  streamingLinks: { spotify: "https://open.spotify.example/album/1", bandcamp: "" },
  buyLinks: "Vinyl | https://shop.example/lp\n\nCD | https://shop.example/cd",
  smartLink: "https://smart.example/undertones",
  preSaveLink: "",
  story: "## Recording\n\nRecorded at Eden Studios.",
  credits: "Produced by Roger Bechirian.",
  personnel: "Feargal Sharkey | vocals\nJohn O'Neill | guitar",
  ...input,
});

describe("Releases", () => {
  it("are added by Editors with every field, as Drafts until published", async () => {
    const { editor, artist } = await givenTeam();
    const release = await createRelease(db, editor, artist.id, form());

    const editable = await editableRelease(db, editor, artist.id, release.id);
    expect(editable.status).toBe("draft");
    expect(editable.draft).toEqual({
      slug: "the-undertones",
      title: "The Undertones",
      type: "album",
      releaseDate: "1979-05-13",
      label: "Sire",
      artwork: null,
      tracks: [
        { title: "Family Entertainment", length: "2:31", lyrics: "" },
        { title: "Teenage Kicks", length: "2:27", lyrics: "Are teenage dreams so hard to beat?\nEvery time she walks down the street" },
      ],
      streamingLinks: { spotify: "https://open.spotify.example/album/1" },
      buyLinks: [
        { label: "Vinyl", url: "https://shop.example/lp" },
        { label: "CD", url: "https://shop.example/cd" },
      ],
      smartLink: "https://smart.example/undertones",
      preSaveLink: null,
      story: [
        { type: "heading", level: 2, text: "Recording" },
        { type: "paragraph", text: "Recorded at Eden Studios." },
      ],
      credits: "Produced by Roger Bechirian.",
      personnel: [
        { name: "Feargal Sharkey", role: "vocals" },
        { name: "John O'Neill", role: "guitar" },
      ],
    });
    expect(await liveRelease(db, artist.id, "the-undertones")).toBeNull();

    await givenPublishable(db, "release", artist.id, release.id);
    await publishRelease(db, editor, artist.id, release.id);
    expect((await liveRelease(db, artist.id, "the-undertones"))?.tracks.map((t) => t.title)).toEqual(["Family Entertainment", "Teenage Kicks"]);
    expect((await listReleases(db, editor, artist.id)).items[0]).toMatchObject({ title: "The Undertones", editStatus: "published" });
  });

  it("keep the tracklist in the order posted, so reordering is saved", async () => {
    const { editor, artist } = await givenTeam();
    const release = await createRelease(db, editor, artist.id, form());
    const reordered = form({
      tracks: [
        { title: "Teenage Kicks", length: "2:27", lyrics: "" },
        { title: "Family Entertainment", length: "2:31", lyrics: "" },
      ],
    });
    await saveReleaseDraft(db, editor, artist.id, release.id, reordered);
    expect((await editableRelease(db, editor, artist.id, release.id)).draft.tracks.map((t) => t.title)).toEqual(["Teenage Kicks", "Family Entertainment"]);
  });

  it("change live only when published, and can be unpublished, discarded and deleted", async () => {
    const { editor, artist } = await givenTeam();
    const release = await createRelease(db, editor, artist.id, form());
    await givenPublishable(db, "release", artist.id, release.id);
    await publishRelease(db, editor, artist.id, release.id);

    await saveReleaseDraft(db, editor, artist.id, release.id, form({ title: "The Undertones (deluxe)", slug: "the-undertones" }));
    expect((await liveRelease(db, artist.id, "the-undertones"))?.title).toBe("The Undertones");
    expect((await editableRelease(db, editor, artist.id, release.id)).status).toBe("changed");
    await discardReleaseDraft(db, editor, artist.id, release.id);
    expect((await editableRelease(db, editor, artist.id, release.id)).status).toBe("published");

    await unpublishRelease(db, editor, artist.id, release.id);
    expect(await liveRelease(db, artist.id, "the-undertones")).toBeNull();
    await deleteRelease(db, editor, artist.id, release.id);
    await expect(editableRelease(db, editor, artist.id, release.id)).rejects.toMatchObject({ code: "release-not-found" });
  });

  it.each([
    [{ title: " " }, "title-missing", "title"],
    [{ type: "bootleg" }, "release-type-invalid", "type"],
    [{ releaseDate: "1979-02-30" }, "release-date-invalid", "releaseDate"],
    [{ tracks: [{ title: "", length: "3:00", lyrics: "" }] }, "release-track-invalid", "tracks"],
    [{ tracks: [{ title: "Song", length: "three minutes", lyrics: "" }] }, "release-track-invalid", "tracks"],
    [{ tracks: Array.from({ length: 101 }, (_, i) => ({ title: `Song ${i}`, length: "", lyrics: "" })) }, "release-track-invalid", "tracks"],
    [{ streamingLinks: { spotify: "http://open.spotify.example" } }, "release-link-invalid", "stream-spotify"],
    [{ smartLink: "javascript:alert(1)" }, "release-link-invalid", "smartLink"],
    [{ buyLinks: "Vinyl https://shop.example/lp" }, "release-buy-links-invalid", "buyLinks"],
    [{ buyLinks: "Vinyl | /shop" }, "release-buy-links-invalid", "buyLinks"],
    [{ personnel: "Feargal Sharkey" }, "release-personnel-invalid", "personnel"],
    [{ credits: "x".repeat(5001) }, "credits-too-long", "credits"],
    [{ artwork: "not-an-id" }, "media-not-found", "artwork"],
  ])("refuse %j", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    await expect(createRelease(db, editor, artist.id, form(change))).rejects.toMatchObject({ code, field });
  });

  it("get unique URL names, and are for Editors and owners only", async () => {
    const { editor, designer, artist } = await givenTeam();
    await createRelease(db, editor, artist.id, form());
    const second = await createRelease(db, editor, artist.id, form());
    expect((await editableRelease(db, editor, artist.id, second.id)).draft.slug).toBe("the-undertones-2");
    await expect(createRelease(db, editor, artist.id, form({ slug: "the-undertones" }))).rejects.toMatchObject({ code: "slug-taken" });
    await expect(createRelease(db, designer, artist.id, form())).rejects.toMatchObject({ code: "not-permitted" });
    await expect(listReleases(db, designer, artist.id)).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("use only the Artist's own artwork, which needs alt text to publish and lists the Release as using it", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-releases-")));
    const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#cc2244" } }).png().toBuffer();
    const image = () => new File([new Uint8Array(bytes)], "sleeve.png", { type: "image/png" });
    const sleeve = await uploadMedia(db, editor, artist.id, image(), { storage, tags: { names: ["live"], createSimilar: true } });
    const foreign = await uploadMedia(db, editor, otherArtist.id, image(), { storage, tags: { names: ["live"], createSimilar: true } });

    await expect(createRelease(db, editor, artist.id, form({ artwork: foreign.id }))).rejects.toMatchObject({ code: "media-not-found", field: "artwork" });
    const release = await createRelease(db, editor, artist.id, form({ artwork: sleeve.id }));
    await expect(publishRelease(db, editor, artist.id, release.id)).rejects.toMatchObject({ code: "image-needs-alt" });

    await updateMedia(db, editor, artist.id, sleeve.id, { title: "Sleeve", altText: "Five lads sitting on a wall", decorative: false });
    await givenPublishable(db, "release", artist.id, release.id);
    await publishRelease(db, editor, artist.id, release.id);
    expect((await liveRelease(db, artist.id, "the-undertones"))?.artwork).toBe(sleeve.id);
    expect((await mediaWithUsage(db, editor, artist.id, sleeve.id)).content).toEqual([{ type: "release", id: release.id, title: "The Undertones" }]);
    await expect(updateMedia(db, editor, artist.id, sleeve.id, { title: "Sleeve", altText: "", decorative: false })).rejects.toMatchObject({
      code: "alt-text-in-use",
    });
  });
});

describe("track audio (#184)", () => {
  const mp3 = (name: string) => new File([new TextEncoder().encode("ID3\x04\x00 not really an mp3")], name, { type: "audio/mpeg" });

  it("links a track to the Artist's own audio, whole or a clip, and lists the Release as using it", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-releases-")));
    const kicks = await uploadMedia(db, editor, artist.id, mp3("teenage-kicks.mp3"), { storage });
    const foreign = await uploadMedia(db, editor, otherArtist.id, mp3("other.mp3"), { storage });
    const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#cc2244" } }).png().toBuffer();
    const sleeve = await uploadMedia(db, editor, artist.id, new File([new Uint8Array(bytes)], "sleeve.png"), { storage, tags: { names: ["live"], createSimilar: true } });
    const track = (audio: string, audioPart = "full") => ({ title: "Teenage Kicks", length: "2:27", lyrics: "", audio, audioPart });

    for (const wrong of [foreign.id, sleeve.id, "not-an-id"]) {
      await expect(createRelease(db, editor, artist.id, form({ tracks: [track(wrong)] }))).rejects.toMatchObject({ code: "release-track-audio-invalid", field: "tracks" });
    }
    const release = await createRelease(db, editor, artist.id, form({ tracks: [track(kicks.id.toUpperCase(), "clip"), track("", "clip"), { ...track(kicks.id, "anything"), title: "Again" }] }));
    expect((await editableRelease(db, editor, artist.id, release.id)).draft.tracks).toEqual([
      { title: "Teenage Kicks", length: "2:27", lyrics: "", audio: { media: kicks.id, part: "clip" } },
      { title: "Teenage Kicks", length: "2:27", lyrics: "" },
      { title: "Again", length: "2:27", lyrics: "", audio: { media: kicks.id, part: "full" } },
    ]);
    expect((await mediaWithUsage(db, editor, artist.id, kicks.id)).content).toEqual([{ type: "release", id: release.id, title: "The Undertones" }]);

    // A row with only audio is not left out as empty: it needs a title.
    await expect(saveReleaseDraft(db, editor, artist.id, release.id, form({ tracks: [{ ...track(kicks.id), title: "", length: "" }] }))).rejects.toMatchObject({ code: "release-track-invalid" });
  });
});

describe("Releases on Sites", () => {
  it("list published Releases of the Artist only, newest first, with the latest out and the next to come", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const publish = async (artistId: string, input: Partial<ReleaseDraftInput>) => {
      const release = await createRelease(db, editor, artistId, form(input));
      await givenPublishable(db, "release", artistId, release.id);
      await publishRelease(db, editor, artistId, release.id);
    };
    await publish(artist.id, { title: "Hypnotised", releaseDate: "1980-04-01" });
    await publish(artist.id, { title: "Teenage Kicks", type: "single", releaseDate: "1978-09-01" });
    await publish(artist.id, { title: "New Album", releaseDate: "2027-03-01" });
    await createRelease(db, editor, artist.id, form({ title: "Unpublished" }));
    await publish(otherArtist.id, { title: "Not theirs" });

    expect((await discography(db, artist.id)).map((r) => r.title)).toEqual(["New Album", "Hypnotised", "Teenage Kicks"]);
    expect((await discography(db, artist.id, { type: "single" })).map((r) => r.title)).toEqual(["Teenage Kicks"]);
    expect((await latestRelease(db, artist.id, "2026-12-10"))?.title).toBe("Hypnotised");
    expect((await nextRelease(db, artist.id, "2026-12-10"))?.title).toBe("New Album");
  });
});
