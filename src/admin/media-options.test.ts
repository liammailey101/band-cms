import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { uploadMedia } from "../media/media";
import { diskStorage, type MediaStorage } from "../media/storage";
import { BROWSE_PAGE_SIZE, browseMedia, mediaPickerOptions } from "./media-options";
import { setStaffRoles } from "./staff";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-browse-")));
});

async function photo(name: string) {
  const bytes = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#335577" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

describe("the media browser's list", () => {
  it("pages one kind of media, searched and filtered by tag, with what the preview needs", async () => {
    const workspace = await givenWorkspace(db, { slug: "mm" });
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
    await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
    const tags = (names: string[]) => ({ tags: { names, createSimilar: false } });
    const stage = await uploadMedia(db, editor, artist.id, await photo("stage.jpg"), { storage, ...tags(["live"]) });
    await uploadMedia(db, editor, artist.id, await photo("promo.jpg"), { storage, ...tags(["promo"]) });
    await uploadMedia(db, editor, artist.id, new File(["%PDF-1.4 x"], "rider.pdf", { type: "application/pdf" }), { storage });

    const images = await browseMedia(db, editor, "mm", artist.id, { type: "image" });
    expect(images).toMatchObject({ total: 2, first: 1, last: 2, page: 1, pageCount: 1 });
    expect(images.tags.map((tag) => tag.name).sort()).toEqual(["live", "promo"]);
    const live = await browseMedia(db, editor, "mm", artist.id, { type: "image", tag: "live" });
    expect(live.items.map((item) => item.id)).toEqual([stage.id]);
    expect(live.items[0]).toMatchObject({ title: "stage", needsAltText: true, width: 1200, height: 800, href: `/mm/artists/${artist.id}/media/${stage.id}` });
    expect(live.items[0].preview).toMatch(new RegExp(`/media/${stage.id}/file/w1024\\.webp\\?v=1$`));
    expect((await browseMedia(db, editor, "mm", artist.id, { type: "image", q: "promo" })).items.map((item) => item.title)).toEqual(["promo"]);
    expect((await browseMedia(db, editor, "mm", artist.id, { type: "file" })).items.map((item) => item.preview)).toEqual([null]);
    expect((await browseMedia(db, editor, "mm", artist.id, { type: "image", page: "9" })).page).toBe(1);
    expect(BROWSE_PAGE_SIZE).toBe(24);

    const picker = await mediaPickerOptions(db, editor, "mm", artist.id, [stage.id, "not-an-id"]);
    expect(picker.chosen.map((item) => item.id)).toEqual([stage.id]);
    expect(picker.browse).toBe(`/mm/artists/${artist.id}/media/browse`);
  });
});
