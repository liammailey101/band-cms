import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { artists } from "../db/schema";
import { listMedia, updateMedia, uploadMedia } from "./media";
import { deleteTag, listTags, mergeTag, renameTag, tagsOfMedia } from "./media-tags";
import { diskStorage, type MediaStorage } from "./storage";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-tags-")));
});

async function photo(name: string) {
  const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#224488" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}
const pdf = (name: string) => new File(["%PDF-1.4 tags"], name, { type: "application/pdf" });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const contributor = await givenStaff(db, { workspaceId: workspace.id, email: "contributor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await db.update(artists).set({ contributorsEnabled: true }).where(eq(artists.id, artist.id));
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [other.id]: "editor" });
  await setStaffRoles(db, workspace.id, contributor.id, { [artist.id]: "contributor" });
  return { editor, contributor, artist, other };
}

const tagged = (...names: string[]) => ({ tags: { names, createSimilar: false } });
const names = async (mediaId: string) => (await tagsOfMedia(db, [mediaId])).get(mediaId) ?? [];

describe("tagging media", () => {
  it("needs a tag on photos and videos, but not on other files", async () => {
    const { editor, artist } = await givenTeam();
    await expect(uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged() })).rejects.toMatchObject({ code: "tags-missing", field: "tags" });
    expect((await listMedia(db, editor, artist.id)).total).toBe(0);
    const file = await uploadMedia(db, editor, artist.id, pdf("rider.pdf"), { storage, ...tagged() });
    expect(await names(file.id)).toEqual([]);

    const item = await uploadMedia(db, editor, artist.id, await photo("b.jpg"), { storage, ...tagged("Live Shots", "1979") });
    expect(await names(item.id)).toEqual(["1979", "live shots"]);
    await expect(updateMedia(db, editor, artist.id, item.id, { title: "B", altText: "x", decorative: false, ...tagged() })).rejects.toMatchObject({ code: "tags-missing" });
  });

  it("uses an existing tag that differs only in case or punctuation, and asks about a close one", async () => {
    const { editor, artist } = await givenTeam();
    const first = await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("live shots") });
    const second = await uploadMedia(db, editor, artist.id, await photo("b.jpg"), { storage, ...tagged("Live-Shots") });
    expect(await names(second.id)).toEqual(["live shots"]);

    await expect(updateMedia(db, editor, artist.id, first.id, { title: "A", altText: "x", decorative: false, ...tagged("live shot") })).rejects.toMatchObject({
      code: "tag-similar",
      field: "tags",
      detail: '["live shot","live shots"]',
    });
    await updateMedia(db, editor, artist.id, first.id, { title: "A", altText: "x", decorative: false, tags: { names: ["live shot"], createSimilar: true } });
    expect(await names(first.id)).toEqual(["live shot"]);
    expect((await listTags(db, editor, artist.id)).map((tag) => [tag.name, tag.count])).toEqual([
      ["live shot", 1],
      ["live shots", 1],
    ]);
  });

  it("keeps each Artist's tags to itself, most used first", async () => {
    const { editor, artist, other } = await givenTeam();
    await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("press", "live") });
    await uploadMedia(db, editor, artist.id, await photo("b.jpg"), { storage, ...tagged("live") });
    await uploadMedia(db, editor, other.id, await photo("c.jpg"), { storage, ...tagged("crowd") });
    expect((await listTags(db, editor, artist.id)).map((tag) => `${tag.name} (${tag.count})`)).toEqual(["live (2)", "press (1)"]);
  });

  it("refuses tags that are too long or have no letters or numbers", async () => {
    const { editor, artist } = await givenTeam();
    await expect(uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("x".repeat(51)) })).rejects.toMatchObject({ code: "tag-too-long" });
    await expect(uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("!!!") })).rejects.toMatchObject({ code: "tag-invalid" });
  });
});

describe("the Tags screen", () => {
  it("renames and merges tags, moving every item, and deletes only unused tags", async () => {
    const { editor, contributor, artist } = await givenTeam();
    const a = await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("gigs", "live") });
    const b = await uploadMedia(db, editor, artist.id, await photo("b.jpg"), { storage, tags: { names: ["gig"], createSimilar: true } });
    const [gig, gigs, live] = await listTags(db, editor, artist.id).then((tags) => ["gig", "gigs", "live"].map((name) => tags.find((tag) => tag.name === name)!));

    await expect(renameTag(db, contributor, artist.id, live.id, "concert")).rejects.toMatchObject({ code: "not-permitted" });
    await renameTag(db, editor, artist.id, live.id, "On Stage");
    expect(await names(a.id)).toEqual(["gigs", "on stage"]);
    await expect(renameTag(db, editor, artist.id, gig.id, "GIGS")).rejects.toMatchObject({ code: "tag-exists" });

    await mergeTag(db, editor, artist.id, gig.id, gigs.id);
    expect(await names(b.id)).toEqual(["gigs"]);
    expect((await listTags(db, editor, artist.id)).map((tag) => `${tag.name} (${tag.count})`)).toEqual(["gigs (2)", "on stage (1)"]);

    await expect(deleteTag(db, editor, artist.id, gigs.id)).rejects.toMatchObject({ code: "tag-in-use" });
    await updateMedia(db, editor, artist.id, a.id, { title: "A", altText: "x", decorative: false, ...tagged("gigs") });
    const onStage = (await listTags(db, editor, artist.id)).find((tag) => tag.name === "on stage")!;
    await deleteTag(db, editor, artist.id, onStage.id);
    expect((await listTags(db, editor, artist.id)).map((tag) => tag.name)).toEqual(["gigs"]);
  });
});

describe("finding media by tag", () => {
  it("lists items with one tag, or those with none", async () => {
    const { editor, artist } = await givenTeam();
    const live = await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tagged("live") });
    const bare = await uploadMedia(db, editor, artist.id, await photo("b.jpg"), { storage });
    expect((await listMedia(db, editor, artist.id, { filter: { tag: "Live" } })).items.map((item) => item.id)).toEqual([live.id]);
    expect((await listMedia(db, editor, artist.id, { filter: { tagged: "none" } })).items.map((item) => item.id)).toEqual([bare.id]);
  });
});
