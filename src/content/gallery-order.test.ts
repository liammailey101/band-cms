import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { galleriesInOrder, setGalleryOrder } from "./gallery-order";
import { createPhotoGallery, publishPhotoGallery } from "./photo-galleries";
import { liveGalleries } from "./photo-galleries-public";
import { createVideoGallery, publishVideoGallery } from "./video-galleries";
import { liveVideoGalleries } from "./video-galleries-public";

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

describe("Hand-set gallery order", () => {
  it("lists Photo galleries in the order Editors set, with galleries added later after them, newest first", async () => {
    const { editor, artist } = await givenTeam();
    const live = async (title: string, date: string) => {
      const gallery = await createPhotoGallery(db, editor, artist.id, { title, date });
      await givenPublishable(db, "photo-gallery", artist.id, gallery.id);
      await publishPhotoGallery(db, editor, artist.id, gallery.id);
      return gallery;
    };
    const a = await live("1978", "1978-01-01");
    const b = await live("1980", "1980-01-01");
    const c = await live("1979", "1979-01-01");
    const draft = await createPhotoGallery(db, editor, artist.id, { title: "Not yet", date: "1990-01-01" });

    const titles = async (order: "newest" | "hand-set") => (await liveGalleries(db, artist.id, { limit: 10, offset: 0, order })).galleries.map((g) => g.title);
    expect(await titles("hand-set")).toEqual(["1980", "1979", "1978"]);

    // Every gallery, published or not, is placed; ids may arrive in any case.
    await setGalleryOrder(db, editor, artist.id, "photo-gallery", [a.id.toUpperCase(), draft.id, c.id, b.id]);
    expect(await titles("hand-set")).toEqual(["1978", "1979", "1980"]);
    expect(await titles("newest")).toEqual(["1980", "1979", "1978"]);
    expect((await galleriesInOrder(db, editor, artist.id, "photo-gallery")).map((g) => [g.title, g.published])).toEqual([
      ["1978", true],
      ["Not yet", false],
      ["1979", true],
      ["1980", true],
    ]);

    await live("1981", "1981-01-01");
    await live("1982", "1982-01-01");
    expect(await titles("hand-set")).toEqual(["1978", "1979", "1980", "1982", "1981"]);
  });

  it("orders Video galleries on their own, and pages through the hand-set order", async () => {
    const { editor, artist } = await givenTeam();
    const ids: string[] = [];
    for (const year of ["1978", "1979", "1980"]) {
      const gallery = await createVideoGallery(db, editor, artist.id, { title: year, date: `${year}-01-01` });
      await givenPublishable(db, "video-gallery", artist.id, gallery.id);
      await publishVideoGallery(db, editor, artist.id, gallery.id);
      ids.push(gallery.id);
    }
    await setGalleryOrder(db, editor, artist.id, "video-gallery", ids);
    const page = async (offset: number) => (await liveVideoGalleries(db, artist.id, { limit: 2, offset, order: "hand-set" })).galleries.map((g) => g.title);
    expect(await page(0)).toEqual(["1978", "1979"]);
    expect(await page(2)).toEqual(["1980"]);
  });

  it("must name each of the Artist's galleries once, and is for those who may change live Content", async () => {
    const { editor, designer, artist, otherArtist } = await givenTeam();
    const one = await createPhotoGallery(db, editor, artist.id, { title: "One", date: "1979-01-01" });
    const two = await createPhotoGallery(db, editor, artist.id, { title: "Two", date: "1979-02-01" });
    const theirs = await createPhotoGallery(db, editor, otherArtist.id, { title: "Theirs", date: "1979-03-01" });

    for (const ids of [[one.id], [one.id, one.id], [one.id, theirs.id], [one.id, two.id, theirs.id], [one.id, "nonsense"]]) {
      await expect(setGalleryOrder(db, editor, artist.id, "photo-gallery", ids)).rejects.toMatchObject({ code: "gallery-order-invalid" });
    }
    // Photo gallery ids do not order Video galleries.
    await expect(setGalleryOrder(db, editor, artist.id, "video-gallery", [one.id, two.id])).rejects.toMatchObject({ code: "gallery-order-invalid" });
    await expect(setGalleryOrder(db, designer, artist.id, "photo-gallery", [two.id, one.id])).rejects.toMatchObject({ code: "not-permitted" });
    await expect(galleriesInOrder(db, designer, artist.id, "photo-gallery")).rejects.toMatchObject({ code: "not-permitted" });
    expect((await galleriesInOrder(db, editor, otherArtist.id, "photo-gallery")).map((g) => g.title)).toEqual(["Theirs"]);
  });
});
