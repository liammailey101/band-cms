import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { resolveMedia } from "../components/media";
import { createNewsPost } from "../content/news";
import { media, newsPosts } from "../db/schema";
import { duplicatesOf, listMedia, readMediaFile, replaceMediaFile, setFocalPoint, updateMedia, uploadMedia } from "./media";
import { diskStorage, type MediaStorage } from "./storage";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-library-")));
});

async function photo(name: string, colour = "#224488", width = 80) {
  const bytes = await sharp({ create: { width, height: 60, channels: 3, background: colour } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}
const pdf = (name: string, text = "a") => new File([`%PDF-1.4 ${text}`], name, { type: "application/pdf" });
const tags = { tags: { names: ["live"], createSimilar: false } };

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [other.id]: "editor" });
  return { editor, artist, other };
}

describe("duplicate uploads", () => {
  it("names the item already in the Artist's library with the same file", async () => {
    const { editor, artist, other } = await givenTeam();
    const first = await uploadMedia(db, editor, artist.id, await photo("IMG_2041.jpg"), { storage, ...tags });
    const again = await uploadMedia(db, editor, artist.id, await photo("copy.jpg"), { storage, ...tags });
    const elsewhere = await uploadMedia(db, editor, other.id, await photo("IMG_2041.jpg"), { storage, ...tags });
    const different = await uploadMedia(db, editor, artist.id, await photo("red.jpg", "#aa2222"), { storage, ...tags });

    expect(await duplicatesOf(db, artist.id, [again.id, different.id])).toEqual([{ id: again.id, filename: "copy.jpg", earlier: { id: first.id, filename: "IMG_2041.jpg" } }]);
    expect(await duplicatesOf(db, other.id, [elsewhere.id])).toEqual([]);
  });
});

describe("replacing a file", () => {
  it("keeps the item and every place it is used, with a new address for the new file", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("old.jpg", "#224488", 80), { storage, ...tags });
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    await db.update(newsPosts).set({ coverImage: item.id }).where(eq(newsPosts.id, post.id));

    const replaced = await replaceMediaFile(db, editor, artist.id, item.id, await photo("new.jpg", "#aa2222", 120), { storage });

    expect(replaced).toMatchObject({ id: item.id, filename: "new.jpg", width: 120, fileVersion: 2, title: "old" });
    expect((await db.select().from(newsPosts).where(eq(newsPosts.id, post.id)))[0].coverImage).toBe(item.id);
    expect(resolveMedia(replaced).src).toBe(`/_media/${item.id}/w120.webp?v=2`);
    expect(await readMediaFile(db, artist.id, item.id, "w120.webp", { storage })).not.toBeNull();
    await expect(replaceMediaFile(db, editor, artist.id, item.id, pdf("rider.pdf"), { storage })).rejects.toMatchObject({ code: "media-replace-kind", field: "file" });
  });
});

describe("focal points", () => {
  it("keep the important part of a photo in view where a Site crops it", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tags });
    expect(resolveMedia(item).focus).toBeNull();

    await setFocalPoint(db, editor, artist.id, item.id, { x: 20, y: 75 });
    const [saved] = await db.select().from(media).where(eq(media.id, item.id));
    expect(resolveMedia(saved).focus).toBe("20% 75%");
    await expect(setFocalPoint(db, editor, artist.id, item.id, { x: 120, y: 5 })).rejects.toMatchObject({ code: "focal-point-invalid" });
  });
});

describe("media library filters", () => {
  it("find images needing alt text, items nothing uses, and items added in a year", async () => {
    const { editor, artist } = await givenTeam();
    const described = await uploadMedia(db, editor, artist.id, await photo("a.jpg"), { storage, ...tags });
    await updateMedia(db, editor, artist.id, described.id, { title: "A", altText: "The band", decorative: false, ...tags });
    const bare = await uploadMedia(db, editor, artist.id, await photo("b.jpg", "#aa2222"), { storage, ...tags });
    const rider = await uploadMedia(db, editor, artist.id, pdf("rider.pdf"), { storage });
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    await db.update(newsPosts).set({ coverImage: described.id }).where(eq(newsPosts.id, post.id));
    await db.update(media).set({ createdAt: new Date("2025-06-01T12:00:00Z") }).where(eq(media.id, rider.id));

    const ids = async (filter: Record<string, string>) => (await listMedia(db, editor, artist.id, { filter })).items.map((item) => item.id).sort();
    expect(await ids({ alt: "missing" })).toEqual([bare.id]);
    expect(await ids({ used: "no" })).toEqual([bare.id, rider.id].sort());
    expect(await ids({ year: "2025" })).toEqual([rider.id]);
  });
});
