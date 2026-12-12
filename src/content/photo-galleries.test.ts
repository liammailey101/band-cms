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
  createPhotoGallery,
  deletePhotoGallery,
  editablePhotoGallery,
  listPhotoGalleries,
  publishPhotoGallery,
  savePhotoGalleryDraft,
  type PhotoGalleryDraftInput,
} from "./photo-galleries";
import { liveGalleries, liveGallery } from "./photo-galleries-public";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-galleries-")));
  const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#448822" } }).png().toBuffer();
  const upload = async (artistId: string, name: string, altText = "The band on stage") => {
    const item = await uploadMedia(db, editor, artistId, new File([new Uint8Array(bytes)], `${name}.png`, { type: "image/png" }), { storage, tags: { names: ["live"], createSimilar: true } });
    if (altText) await updateMedia(db, editor, artistId, item.id, { title: name, altText, decorative: false });
    return item;
  };
  return { editor, designer, artist, otherArtist, upload };
}

const form = (input: Partial<PhotoGalleryDraftInput>): PhotoGalleryDraftInput => ({
  title: "Belfast, 1979",
  slug: "",
  date: "1979-12-10",
  description: "",
  cover: "",
  photos: [],
  add: [],
  ...input,
});

describe("Photo galleries", () => {
  it("are started by Editors, take photos from the library in order with captions and credits, and go live when published", async () => {
    const { editor, artist, upload } = await givenTeam();
    const [one, two, three] = [await upload(artist.id, "one"), await upload(artist.id, "two"), await upload(artist.id, "three")];
    const gallery = await createPhotoGallery(db, editor, artist.id, { title: "Belfast, 1979", date: "1979-12-10" });

    await savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ add: [one.id, two.id] }));
    // Reordered, captioned, and a third added at the end; one added twice is kept once.
    await savePhotoGalleryDraft(
      db,
      editor,
      artist.id,
      gallery.id,
      form({
        photos: [
          { media: two.id, caption: " On stage ", credit: "Jane Doe" },
          { media: one.id, caption: "", credit: "" },
        ],
        add: [three.id, one.id],
      }),
    );
    const editable = await editablePhotoGallery(db, editor, artist.id, gallery.id);
    expect(editable.draft.photos).toEqual([
      { media: two.id, caption: "On stage", credit: "Jane Doe" },
      { media: one.id, caption: "", credit: "" },
      { media: three.id, caption: "", credit: "" },
    ]);
    expect(await liveGallery(db, artist.id, { slug: "belfast-1979" })).toBeNull();

    await givenPublishable(db, "photo-gallery", artist.id, gallery.id);
    await publishPhotoGallery(db, editor, artist.id, gallery.id);
    expect((await liveGallery(db, artist.id, { slug: "belfast-1979" }))?.photos.map((p) => p.media)).toEqual([two.id, one.id, three.id]);
    expect((await listPhotoGalleries(db, editor, artist.id)).items[0]).toMatchObject({ photoCount: 3, editStatus: "published" });
    expect((await mediaWithUsage(db, editor, artist.id, one.id)).content).toEqual([{ type: "photo-gallery", id: gallery.id, title: "Belfast, 1979" }]);
  });

  it("list galleries newest first with photo counts, using the first photo as cover unless one is chosen", async () => {
    const { editor, artist, upload } = await givenTeam();
    const [one, two] = [await upload(artist.id, "one"), await upload(artist.id, "two")];
    const older = await createPhotoGallery(db, editor, artist.id, { title: "Older", date: "1978-01-01" });
    await savePhotoGalleryDraft(db, editor, artist.id, older.id, form({ title: "Older", date: "1978-01-01", add: [one.id, two.id] }));
    await givenPublishable(db, "photo-gallery", artist.id, older.id);
    await publishPhotoGallery(db, editor, artist.id, older.id);
    const newer = await createPhotoGallery(db, editor, artist.id, { title: "Newer", date: "1980-01-01" });
    await savePhotoGalleryDraft(db, editor, artist.id, newer.id, form({ title: "Newer", date: "1980-01-01", cover: two.id, add: [one.id] }));
    await givenPublishable(db, "photo-gallery", artist.id, newer.id);
    await publishPhotoGallery(db, editor, artist.id, newer.id);
    await createPhotoGallery(db, editor, artist.id, { title: "Unpublished", date: "1990-01-01" });

    const { galleries, total } = await liveGalleries(db, artist.id, { limit: 10, offset: 0 });
    expect(total).toBe(2);
    expect(galleries.map((g) => [g.title, g.photoCount, g.coverMedia])).toEqual([
      ["Newer", 1, two.id],
      ["Older", 2, one.id],
    ]);
  });

  it("publish only once every photo has alt text, and use only the Artist's own images", async () => {
    const { editor, artist, otherArtist, upload } = await givenTeam();
    const undescribed = await upload(artist.id, "undescribed", "");
    const foreign = await upload(otherArtist.id, "foreign");
    const gallery = await createPhotoGallery(db, editor, artist.id, { title: "Belfast, 1979", date: "1979-12-10" });

    await expect(savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ add: [foreign.id] }))).rejects.toMatchObject({ code: "media-not-found", field: "photos" });
    await expect(savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ cover: foreign.id }))).rejects.toMatchObject({ code: "media-not-found", field: "cover" });
    await savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ add: [undescribed.id] }));
    await expect(publishPhotoGallery(db, editor, artist.id, gallery.id)).rejects.toMatchObject({ code: "image-needs-alt" });
    await updateMedia(db, editor, artist.id, undescribed.id, { title: "Now described", altText: "The band on stage", decorative: false });
    await givenPublishable(db, "photo-gallery", artist.id, gallery.id);
    await publishPhotoGallery(db, editor, artist.id, gallery.id);
    await expect(updateMedia(db, editor, artist.id, undescribed.id, { title: "x", altText: "", decorative: false })).rejects.toMatchObject({ code: "alt-text-in-use" });
  });

  it.each([
    [{ title: "" }, "title-missing", "title"],
    [{ date: "1979-13-01" }, "gallery-date-invalid", "date"],
  ])("refuse %j", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    const gallery = await createPhotoGallery(db, editor, artist.id, { title: "Belfast", date: "1979-12-10" });
    await expect(savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form(change))).rejects.toMatchObject({ code, field });
  });

  it("take an optional description of up to 2,000 characters, live once published", async () => {
    const { editor, artist } = await givenTeam();
    const gallery = await createPhotoGallery(db, editor, artist.id, { title: "Belfast", date: "1979-12-10" });
    await savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ description: "  Taken at the Ulster Hall.\nBy a fan.  " }));
    expect((await editablePhotoGallery(db, editor, artist.id, gallery.id)).draft.description).toBe("Taken at the Ulster Hall.\nBy a fan.");
    await givenPublishable(db, "photo-gallery", artist.id, gallery.id);
    await publishPhotoGallery(db, editor, artist.id, gallery.id);
    expect((await liveGallery(db, artist.id, { id: gallery.id }))?.description).toBe("Taken at the Ulster Hall.\nBy a fan.");

    await expect(savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ description: "x".repeat(2001) }))).rejects.toMatchObject({
      code: "description-too-long",
      field: "description",
    });
  });

  it("are for Editors and owners only, and can be deleted while their photos stay in the library", async () => {
    const { editor, designer, artist, upload } = await givenTeam();
    const photo = await upload(artist.id, "kept");
    await expect(createPhotoGallery(db, designer, artist.id, { title: "No", date: "1979-12-10" })).rejects.toMatchObject({ code: "not-permitted" });
    const gallery = await createPhotoGallery(db, editor, artist.id, { title: "Belfast", date: "1979-12-10" });
    await savePhotoGalleryDraft(db, editor, artist.id, gallery.id, form({ add: [photo.id] }));
    await deletePhotoGallery(db, editor, artist.id, gallery.id);
    await expect(editablePhotoGallery(db, editor, artist.id, gallery.id)).rejects.toMatchObject({ code: "gallery-not-found" });
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).item.id).toBe(photo.id);
  });
});
