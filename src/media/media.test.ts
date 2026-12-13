import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { imageVariantWidths, MEDIA_VARIANT_WIDTHS } from "./image-variants";
import { addComponent, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import {
  deleteMedia,
  deleteUnusedMedia,
  listMedia,
  loadArtistMedia,
  mediaWithUsage,
  readMediaFile,
  SOCIAL_JPEG,
  updateMedia,
  uploadMedia,
} from "./media";
import { diskStorage, type MediaStorage } from "./storage";
import { newsPosts, songs } from "../db/schema";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-media-")));
});

async function photo(name: string, width = 2000, height = 1000) {
  const bytes = await sharp({ create: { width, height, channels: 3, background: "#884422" } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: "secret-gps-stand-in" } } })
    .toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

async function givenTeam() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const stranger = await givenStaff(db, { workspaceId: workspace.id, email: "stranger@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { editor, designer, stranger, artist, otherArtist };
}

describe("uploading media", () => {
  it("lets Editors and Designers of the Artist upload, and stores resized WebP copies of images", async () => {
    const { editor, designer, artist } = await givenTeam();

    const item = await uploadMedia(db, editor, artist.id, await photo("Live at Glastonbury.jpg"), { storage });
    await uploadMedia(db, designer, artist.id, await photo("small.jpg", 300, 200), { storage });

    expect(item).toMatchObject({ kind: "image", title: "Live at Glastonbury", width: 2000, height: 1000 });
    expect(item.variants).toEqual([...MEDIA_VARIANT_WIDTHS.filter((w) => w < 2000), 2000]);
    const variant = await readMediaFile(db, artist.id, item.id, "w640.webp", { storage });
    expect(variant?.contentType).toBe("image/webp");
    const meta = await sharp(variant!.bytes).metadata();
    expect(meta).toMatchObject({ width: 640, height: 320, format: "webp" });
    expect(meta.exif).toBeUndefined();
    const small = (await listMedia(db, designer, artist.id)).items.find((m) => m.title === "small")!;
    expect(small.variants).toEqual([300]);
  });

  it("keeps files other than images as they are, served under their own type", async () => {
    const { editor, artist } = await givenTeam();
    const pdf = new File([new TextEncoder().encode("%PDF-1.7 press kit")], "EPK 2027.pdf", { type: "application/pdf" });

    const item = await uploadMedia(db, editor, artist.id, pdf, { storage });

    expect(item).toMatchObject({ kind: "file", contentType: "application/pdf", filename: "EPK 2027.pdf" });
    const file = await readMediaFile(db, artist.id, item.id, "original", { storage });
    expect(new TextDecoder().decode(file!.bytes)).toBe("%PDF-1.7 press kit");
  });

  it("refuses files it can't vouch for, and people without a role on the Artist", async () => {
    const { editor, stranger, artist } = await givenTeam();
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'], "logo.svg", { type: "image/svg+xml" });

    await expect(uploadMedia(db, editor, artist.id, svg, { storage })).rejects.toMatchObject({ code: "media-unsupported" });
    await expect(uploadMedia(db, editor, artist.id, new File([], "empty.jpg"), { storage })).rejects.toMatchObject({ code: "media-missing" });
    await expect(uploadMedia(db, stranger, artist.id, await photo("x.jpg"), { storage })).rejects.toMatchObject({ code: "artist-not-found" });
  });
});

describe("the media library", () => {
  it("lists an Artist's media newest first, searchable by title, and never another Artist's", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    await uploadMedia(db, editor, artist.id, await photo("Derry 1978.jpg", 100, 100), { storage });
    await uploadMedia(db, editor, artist.id, await photo("Teenage Kicks sleeve.jpg", 100, 100), { storage });

    expect((await listMedia(db, editor, artist.id)).items.map((m) => m.title)).toEqual(["Teenage Kicks sleeve", "Derry 1978"]);
    expect((await listMedia(db, editor, artist.id, { filter: { q: "kicks" } })).items.map((m) => m.title)).toEqual(["Teenage Kicks sleeve"]);
    expect((await listMedia(db, editor, artist.id, { filter: { q: "%" } })).items.length).toBe(0);
    const searchedPage = await listMedia(db, editor, artist.id, { filter: { q: "e" }, page: { page: 2, size: 1 } });
    expect(searchedPage).toMatchObject({ total: 2, page: 2, pageCount: 2 });
    expect(searchedPage.items.map((m) => m.title)).toEqual(["Derry 1978"]);
    await expect(listMedia(db, editor, otherArtist.id)).rejects.toMatchObject({ code: "artist-not-found" });
  });

  it("keeps alt text, or a decorative mark, on images", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("crowd.jpg", 100, 100), { storage });

    await updateMedia(db, editor, artist.id, item.id, { title: "Crowd", altText: "A packed crowd singing along", decorative: false });
    expect((await listMedia(db, editor, artist.id)).items[0]).toMatchObject({ title: "Crowd", altText: "A packed crowd singing along" });

    await expect(updateMedia(db, editor, artist.id, item.id, { title: "", altText: "", decorative: false })).rejects.toMatchObject({
      code: "name-missing",
    });
  });

  it("keeps an image's caption and photo credit, for press photos", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("band.jpg", 100, 100), { storage });
    await updateMedia(db, editor, artist.id, item.id, { title: "Band 2024", altText: "The band on a wall", decorative: false, caption: "  The Undertones, 2024 ", credit: "Photo: Sam Lee" });
    expect((await listMedia(db, editor, artist.id)).items[0]).toMatchObject({ caption: "The Undertones, 2024", credit: "Photo: Sam Lee" });
    // Left out, they stay as they were.
    await updateMedia(db, editor, artist.id, item.id, { title: "Band", altText: "The band on a wall", decorative: false });
    expect((await listMedia(db, editor, artist.id)).items[0]).toMatchObject({ caption: "The Undertones, 2024", credit: "Photo: Sam Lee" });
    await expect(
      updateMedia(db, editor, artist.id, item.id, { title: "Band", altText: "x", decorative: false, credit: "x".repeat(121) }),
    ).rejects.toMatchObject({ code: "credit-too-long", field: "credit" });
  });

  it("refuses details with every problem at once: long or unhelpful alt text, long captions and credits", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("derry-gig.jpg", 100, 100), { storage });
    const refusal = await updateMedia(db, editor, artist.id, item.id, { title: "", altText: "x".repeat(251), decorative: false, caption: "x".repeat(301), credit: "x".repeat(121), tags: { names: [], createSimilar: false } }).catch((e) => e);
    expect(refusal.problems).toEqual([
      { field: "title", code: "name-missing" },
      { field: "tags", code: "tags-missing" },
      { field: "altText", code: "alt-text-too-long" },
      { field: "caption", code: "caption-too-long" },
      { field: "credit", code: "credit-too-long" },
    ]);
    // The file's own name says nothing to someone who can't see it.
    await expect(updateMedia(db, editor, artist.id, item.id, { title: "Derry", altText: "derry-gig", decorative: false })).rejects.toMatchObject({
      code: "alt-text-unhelpful",
      field: "altText",
    });
    await expect(updateMedia(db, editor, artist.id, item.id, { title: "Derry", altText: "Photo", decorative: false })).rejects.toMatchObject({ code: "alt-text-unhelpful" });
  });

  it("deletes media and its files, saying first which Pages use it", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("old.jpg", 100, 100), { storage });

    expect((await mediaWithUsage(db, editor, artist.id, item.id)).usage).toEqual([]);
    await deleteMedia(db, editor, artist.id, item.id, { storage });

    expect((await listMedia(db, editor, artist.id)).items).toEqual([]);
    expect(await readMediaFile(db, artist.id, item.id, "w100.webp", { storage })).toBeNull();
  });

  it("counts photos in rich text (a News post's body, a Song's notes) as used, so they can't be deleted from under it", async () => {
    const { editor, artist } = await givenTeam();
    const inBody = await uploadMedia(db, editor, artist.id, await photo("body.jpg", 100, 100), { storage });
    const inNotes = await uploadMedia(db, editor, artist.id, await photo("notes.jpg", 100, 100), { storage });
    const spare = await uploadMedia(db, editor, artist.id, await photo("spare.jpg", 100, 100), { storage });
    await db.insert(newsPosts).values({ artistId: artist.id, slug: "gig", title: "Gig", summary: "", body: [{ type: "image", media: inBody.id }] });
    await db.insert(songs).values({ artistId: artist.id, slug: "kicks", title: "Teenage Kicks", notes: [{ type: "image", media: inNotes.id }] });

    expect((await mediaWithUsage(db, editor, artist.id, inBody.id)).content).toEqual([{ type: "news", id: expect.any(String), title: "Gig" }]);
    expect((await mediaWithUsage(db, editor, artist.id, inNotes.id)).content).toEqual([{ type: "song", id: expect.any(String), title: "Teenage Kicks" }]);
    expect((await listMedia(db, editor, artist.id, { filter: { used: "no" } })).items.map((item) => item.id)).toEqual([spare.id]);
    await expect(deleteUnusedMedia(db, editor, artist.id, inNotes.id, { storage })).rejects.toMatchObject({ code: "media-in-use" });
  });

  it("accepts an Artist id in capitals, as a URL may carry it", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id.toUpperCase(), await photo("caps.jpg", 100, 100), { storage });
    expect(await readMediaFile(db, artist.id, item.id, "w100.webp", { storage })).not.toBeNull();
    await deleteMedia(db, editor, artist.id.toUpperCase(), item.id, { storage });
    expect(await storage.get(`${artist.id}/${item.id}/original`)).toBeNull();
  });
});

describe("media on Sites", () => {
  it("is served only for the Artist it belongs to, and image originals never", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("a.jpg", 700, 100), { storage });

    expect(await readMediaFile(db, otherArtist.id, item.id, "w640.webp", { storage })).toBeNull();
    expect(await readMediaFile(db, artist.id, item.id, "original", { storage })).toBeNull();
    expect(await readMediaFile(db, artist.id, item.id, "w9999.webp", { storage })).toBeNull();
    expect(await readMediaFile(db, artist.id, "not-a-uuid", "w640.webp", { storage })).toBeNull();
  });

  it("serves an image as a JPEG for social networks, at most 1600 wide", async () => {
    const { editor, artist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("wide.jpg", 3000, 1500), { storage });
    const file = await readMediaFile(db, artist.id, item.id, SOCIAL_JPEG, { storage });
    expect(file?.contentType).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(file!.bytes)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBeLessThanOrEqual(1600);
  });

  it("resolves media ids used on a Page, for that Artist only", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const item = await uploadMedia(db, editor, artist.id, await photo("a.jpg", 700, 100), { storage });

    const found = await loadArtistMedia(db, artist.id, [item.id, "junk"]);
    expect(found.get(item.id)).toMatchObject({ kind: "image", width: 700, variants: [320, 640, 700] });
    expect((await loadArtistMedia(db, otherArtist.id, [item.id])).size).toBe(0);
  });
});

describe("images on Pages", () => {
  it("can't be published without alt text, and their Pages are listed before deleting", async () => {
    const { designer, artist } = await givenTeam();
    const workspaceId = artist.workspaceId;
    const site = await createSite(db, workspaceId, artist.id, { name: "Main", subdomain: "undertones" });
    const page = await createPage(db, designer, site.id, { title: "Gallery", slug: "gallery" });
    const item = await uploadMedia(db, designer, artist.id, await photo("stage.jpg", 100, 100), { storage });
    await addComponent(db, designer, page.id, "image");
    const [placed] = (await editablePage(db, designer, page.id)).draft.components;
    const settings = new FormData();
    settings.set("image", item.id);
    settings.set("caption", "");
    settings.set("width", "content");
    await updateComponent(db, designer, page.id, placed.id, settings);

    await expect(publishPage(db, designer, page.id)).rejects.toMatchObject({ code: "image-needs-alt" });
    await updateMedia(db, designer, artist.id, item.id, { title: "Stage", altText: "", decorative: true, tags: { names: ["live"], createSimilar: true } });
    await publishPage(db, designer, page.id);

    expect((await mediaWithUsage(db, designer, artist.id, item.id)).usage).toEqual([
      expect.objectContaining({ pageId: page.id, title: "Gallery", path: "/gallery", siteName: "Main" }),
    ]);
    // Once on a Page, its description can be changed but not taken away.
    await expect(updateMedia(db, designer, artist.id, item.id, { title: "Stage", altText: "", decorative: false })).rejects.toMatchObject({
      code: "alt-text-in-use",
      field: "altText",
    });
    await updateMedia(db, designer, artist.id, item.id, { title: "Stage", altText: "The stage before the gig", decorative: false });
  });
});

describe("image copy widths", () => {
  it("are every standard width below the image's own, plus its own up to the largest", () => {
    expect(imageVariantWidths(300)).toEqual([300]);
    expect(imageVariantWidths(640)).toEqual([320, 640]);
    expect(imageVariantWidths(2400)).toEqual([320, 640, 1024, 1600, 2400]);
    expect(imageVariantWidths(4000)).toEqual([320, 640, 1024, 1600, 2400]);
  });
});
