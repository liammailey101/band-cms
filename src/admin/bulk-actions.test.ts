import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createGig, editableGig, listGigs, publishGig, type GigDraftInput } from "../content/gigs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { createNewsPost } from "../content/news";
import { newsPosts } from "../db/schema";
import { listMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import { tagsOfMedia } from "../media/media-tags";
import { bulkContentAction, bulkDeleteUnusedMedia, bulkTagMedia } from "./bulk-actions";
import { setStaffRoles } from "./staff";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { editor, designer, artist };
}

const gig = (venue: string): GigDraftInput => ({
  slug: "",
  date: "2027-03-14",
  time: "19:30",
  venue,
  city: "Belfast",
  country: "UK",
  ticketUrl: "https://tickets.example.com",
  status: "on-sale",
  supportActs: "",
  setList: "",
  galleryUrl: "",
});

describe("bulk actions on Content", () => {
  it("do each item as if one by one, saying how many were done and which were refused and why", async () => {
    const { editor, artist } = await givenTeam();
    const harp = await createGig(db, editor, artist.id, gig("Harp Bar"));
    const ulster = await createGig(db, editor, artist.id, gig("Ulster Hall"));
    await publishGig(db, editor, artist.id, ulster.id);

    const result = await bulkContentAction(db, editor, artist.id, "gig", "publish", [harp.id, ulster.id]);

    expect(result).toEqual({ done: 1, refused: [{ name: "Ulster Hall, Belfast", code: "nothing-to-publish" }] });
    expect((await editableGig(db, editor, artist.id, harp.id)).status).toBe("published");
  });

  it("unpublish and delete, naming items that no longer exist", async () => {
    const { editor, artist } = await givenTeam();
    const harp = await createGig(db, editor, artist.id, gig("Harp Bar"));
    await publishGig(db, editor, artist.id, harp.id);

    expect(await bulkContentAction(db, editor, artist.id, "gig", "unpublish", [harp.id])).toEqual({ done: 1, refused: [] });
    expect((await editableGig(db, editor, artist.id, harp.id)).status).toBe("draft");
    const missing = "00000000-0000-4000-8000-000000000000";
    expect(await bulkContentAction(db, editor, artist.id, "gig", "delete", [harp.id, missing])).toEqual({
      done: 1,
      refused: [{ name: "An item no longer here", code: "gig-not-found" }],
    });
    expect((await listGigs(db, editor, artist.id)).total).toBe(0);
  });

  it("refuse every item for Staff whose role doesn't allow the action, and an item of another type", async () => {
    const { editor, designer, artist } = await givenTeam();
    const harp = await createGig(db, editor, artist.id, gig("Harp Bar"));
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });

    await expect(bulkContentAction(db, designer, artist.id, "gig", "publish", [harp.id])).rejects.toMatchObject({ code: "not-permitted" });
    expect(await bulkContentAction(db, editor, artist.id, "gig", "delete", [post.id])).toEqual({
      done: 0,
      refused: [{ name: "An item no longer here", code: "gig-not-found" }],
    });
  });

  it("need at least one item, and no more than a page", async () => {
    const { editor, artist } = await givenTeam();
    await expect(bulkContentAction(db, editor, artist.id, "gig", "publish", [])).rejects.toMatchObject({ code: "bulk-nothing-chosen" });
    await expect(bulkContentAction(db, editor, artist.id, "gig", "publish", Array(101).fill("x"))).rejects.toMatchObject({ code: "bulk-too-many" });
  });
});

describe("deleting unused media in bulk", () => {
  it("deletes only what nothing uses, naming each item still in use", async () => {
    const { editor, designer, artist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-bulk-media-")));
    const file = (name: string) => new File(["%PDF-1.4 a"], name, { type: "application/pdf" });
    const spare = await uploadMedia(db, editor, artist.id, file("spare.pdf"), { storage });
    const cover = await uploadMedia(db, editor, artist.id, file("cover.pdf"), { storage });
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    await db.update(newsPosts).set({ coverImage: cover.id }).where(eq(newsPosts.id, post.id));

    expect(await bulkDeleteUnusedMedia(db, editor, artist.id, [spare.id, cover.id], { storage })).toEqual({
      done: 1,
      refused: [{ name: "cover", code: "media-in-use" }],
    });
    expect((await listMedia(db, editor, artist.id)).items.map((item) => item.id)).toEqual([cover.id]);
    await expect(bulkDeleteUnusedMedia(db, designer, artist.id, [], { storage })).rejects.toMatchObject({ code: "bulk-nothing-chosen" });
  });
});

describe("tagging media in bulk", () => {
  it("adds and removes tags on every ticked item, refusing to leave a photo with none", async () => {
    const { editor, artist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-bulk-tags-")));
    const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#123456" } }).png().toBuffer();
    const photo = await uploadMedia(db, editor, artist.id, new File([new Uint8Array(bytes)], "gig.png", { type: "image/png" }), { storage, tags: { names: ["live"], createSimilar: false } });
    const rider = await uploadMedia(db, editor, artist.id, new File(["%PDF-1.4 r"], "rider.pdf", { type: "application/pdf" }), { storage });
    const tagsOf = async (id: string) => (await tagsOfMedia(db, [id])).get(id) ?? [];

    expect(await bulkTagMedia(db, editor, artist.id, "add-tags", [photo.id, rider.id], { names: ["1979", "Press"], createSimilar: false })).toEqual({ done: 2, refused: [] });
    expect(await tagsOf(photo.id)).toEqual(["1979", "live", "press"]);

    const removed = await bulkTagMedia(db, editor, artist.id, "remove-tags", [photo.id, rider.id], { names: ["live", "1979", "press"], createSimilar: false });
    expect(removed).toEqual({ done: 1, refused: [{ name: "gig", code: "tags-missing" }] });
    expect(await tagsOf(rider.id)).toEqual([]);
    await expect(bulkTagMedia(db, editor, artist.id, "add-tags", [photo.id], { names: [], createSimilar: false })).rejects.toMatchObject({ code: "bulk-tags-missing" });
  });
});
