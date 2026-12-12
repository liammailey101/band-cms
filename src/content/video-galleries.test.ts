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
  createVideoGallery,
  deleteVideoGallery,
  editableVideoGallery,
  listVideoGalleries,
  publishVideoGallery,
  saveVideoGalleryDraft,
  type VideoGalleryDraftInput,
} from "./video-galleries";
import { liveVideoGalleries, liveVideoGallery } from "./video-galleries-public";

const db = useTestDb({ beforeEach, afterAll });

const MP4 = new Uint8Array(Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom", "latin1"));
const VTT = new TextEncoder().encode("WEBVTT\n\n00:00.000 --> 00:02.000\nHello\n");

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-videos-")));
  const file = (artistId: string, name: string, bytes: Uint8Array<ArrayBuffer>, type: string) =>
    uploadMedia(db, editor, artistId, new File([bytes], name, { type }), { storage, tags: { names: ["live"], createSimilar: true } });
  const image = async (artistId: string, altText = "The band") => {
    const png = await sharp({ create: { width: 32, height: 18, channels: 3, background: "#224488" } }).png().toBuffer();
    const item = await file(artistId, "cover.png", new Uint8Array(png), "image/png");
    if (altText) await updateMedia(db, editor, artistId, item.id, { title: "cover", altText, decorative: false });
    return item;
  };
  return { editor, designer, artist, otherArtist, file, image };
}

const form = (input: Partial<VideoGalleryDraftInput>): VideoGalleryDraftInput => ({
  title: "Live at the Ulster Hall",
  slug: "",
  date: "1979-12-10",
  description: "",
  cover: "",
  videos: [],
  addLinks: "",
  addUploads: [],
  ...input,
});

const video = (source: string, ref: string, change: Partial<VideoGalleryDraftInput["videos"][number]> = {}) => ({
  source,
  ref,
  title: "",
  description: "",
  captions: "",
  ...change,
});

describe("Video galleries", () => {
  it("take YouTube and Vimeo links and uploaded videos, in order with titles and descriptions, and go live when published", async () => {
    const { editor, artist, file } = await givenTeam();
    const upload = await file(artist.id, "encore.mp4", MP4, "video/mp4");
    const captions = await file(artist.id, "encore.vtt", VTT, "text/vtt");
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Live at the Ulster Hall", date: "1979-12-10" });

    await saveVideoGalleryDraft(
      db,
      editor,
      artist.id,
      gallery.id,
      form({ addLinks: "https://youtu.be/dQw4w9WgXcQ\n\n  https://vimeo.com/76979871/ab12cd34ef  \r\n", addUploads: [upload.id] }),
    );
    // Reordered and described; a link added again is kept once, and an empty row is ignored.
    await saveVideoGalleryDraft(
      db,
      editor,
      artist.id,
      gallery.id,
      form({
        description: " The whole set. ",
        videos: [
          video("upload", upload.id, { title: " Encore ", captions: captions.id }),
          video("youtube", "dQw4w9WgXcQ", { title: "Teenage Kicks", description: "Opening song." }),
          video("vimeo", "76979871/ab12cd34ef"),
          video("", ""),
        ],
        addLinks: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      }),
    );
    const editable = await editableVideoGallery(db, editor, artist.id, gallery.id);
    expect(editable.draft).toMatchObject({ description: "The whole set." });
    expect(editable.draft.videos).toEqual([
      { source: "upload", ref: upload.id, title: "Encore", description: "", date: "", captions: captions.id },
      { source: "youtube", ref: "dQw4w9WgXcQ", title: "Teenage Kicks", description: "Opening song.", date: "", captions: null },
      { source: "vimeo", ref: "76979871/ab12cd34ef", title: "", description: "", date: "", captions: null },
    ]);
    expect(await liveVideoGallery(db, artist.id, { slug: "live-at-the-ulster-hall" })).toBeNull();

    await givenPublishable(db, "video-gallery", artist.id, gallery.id);
    await publishVideoGallery(db, editor, artist.id, gallery.id);
    expect((await liveVideoGallery(db, artist.id, { slug: "live-at-the-ulster-hall" }))?.videos).toHaveLength(3);
    expect((await listVideoGalleries(db, editor, artist.id)).items[0]).toMatchObject({ videoCount: 3, editStatus: "published" });
    for (const used of [upload, captions]) {
      expect((await mediaWithUsage(db, editor, artist.id, used.id)).content).toEqual([{ type: "video-gallery", id: gallery.id, title: "Live at the Ulster Hall" }]);
    }
  });

  it("list published galleries newest first with their covers, descriptions and video counts", async () => {
    const { editor, artist, image } = await givenTeam();
    const cover = await image(artist.id);
    const older = await createVideoGallery(db, editor, artist.id, { title: "Older", date: "1978-01-01" });
    await saveVideoGalleryDraft(db, editor, artist.id, older.id, form({ title: "Older", date: "1978-01-01", addLinks: "https://youtu.be/dQw4w9WgXcQ" }));
    await givenPublishable(db, "video-gallery", artist.id, older.id);
    await publishVideoGallery(db, editor, artist.id, older.id);
    const newer = await createVideoGallery(db, editor, artist.id, { title: "Newer", date: "1980-01-01" });
    await saveVideoGalleryDraft(db, editor, artist.id, newer.id, form({ title: "Newer", date: "1980-01-01", description: "Promo videos", cover: cover.id }));
    await givenPublishable(db, "video-gallery", artist.id, newer.id);
    await publishVideoGallery(db, editor, artist.id, newer.id);
    await createVideoGallery(db, editor, artist.id, { title: "Unpublished", date: "1990-01-01" });

    const { galleries, total } = await liveVideoGalleries(db, artist.id, { limit: 10, offset: 0 });
    expect(total).toBe(2);
    expect(galleries.map((g) => [g.title, g.videoCount, g.cover, g.description])).toEqual([
      ["Newer", 1, cover.id, "Promo videos"],
      ["Older", 1, null, ""],
    ]);
  });

  it("publish only once the cover has alt text, and use only the Artist's own videos, captions and images", async () => {
    const { editor, artist, otherArtist, file, image } = await givenTeam();
    const undescribed = await image(artist.id, "");
    const foreignVideo = await file(otherArtist.id, "theirs.mp4", MP4, "video/mp4");
    const foreignCaptions = await file(otherArtist.id, "theirs.vtt", VTT, "text/vtt");
    const ownVideo = await file(artist.id, "ours.mp4", MP4, "video/mp4");
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Videos", date: "1979-12-10" });
    const save = (input: Partial<VideoGalleryDraftInput>) => saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form(input));

    await expect(save({ addUploads: [foreignVideo.id] })).rejects.toMatchObject({ code: "video-invalid", field: "videos" });
    await expect(save({ addUploads: [undescribed.id] })).rejects.toMatchObject({ code: "video-invalid", field: "videos" });
    await expect(save({ videos: [video("upload", ownVideo.id, { captions: foreignCaptions.id })] })).rejects.toMatchObject({ code: "video-captions-invalid" });
    await expect(save({ videos: [video("upload", ownVideo.id, { captions: ownVideo.id })] })).rejects.toMatchObject({ code: "video-captions-invalid" });
    await expect(save({ cover: ownVideo.id })).rejects.toMatchObject({ code: "media-not-found", field: "cover" });

    await save({ cover: undescribed.id });
    await givenPublishable(db, "video-gallery", artist.id, gallery.id);
    await expect(publishVideoGallery(db, editor, artist.id, gallery.id)).rejects.toMatchObject({ code: "image-needs-alt" });
    await updateMedia(db, editor, artist.id, undescribed.id, { title: "cover", altText: "The band on stage", decorative: false });
    await publishVideoGallery(db, editor, artist.id, gallery.id);
    await expect(updateMedia(db, editor, artist.id, undescribed.id, { title: "x", altText: "", decorative: false })).rejects.toMatchObject({ code: "alt-text-in-use" });
  });

  it("publish uploaded videos only with captions, and name the video at fault", async () => {
    const { editor, artist, file } = await givenTeam();
    const upload = await file(artist.id, "silent.mp4", MP4, "video/mp4");
    const captions = await file(artist.id, "silent.vtt", VTT, "text/vtt");
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Videos", date: "1979-12-10" });
    await saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ addLinks: "https://youtu.be/dQw4w9WgXcQ", addUploads: [upload.id] }));
    await expect(publishVideoGallery(db, editor, artist.id, gallery.id)).rejects.toMatchObject({ code: "video-needs-captions", field: "videos", detail: "2" });
    await expect(
      saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ videos: [video("youtube", "dQw4w9WgXcQ"), video("upload", upload.id, { captions: upload.id })] })),
    ).rejects.toMatchObject({ code: "video-captions-invalid", detail: "2" });
    await saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ videos: [video("youtube", "dQw4w9WgXcQ"), video("upload", upload.id, { captions: captions.id })] }));
    await givenPublishable(db, "video-gallery", artist.id, gallery.id);
    await publishVideoGallery(db, editor, artist.id, gallery.id);
  });

  it.each([
    [{ title: "" }, "title-missing", "title"],
    [{ date: "1979-02-30" }, "gallery-date-invalid", "date"],
    [{ description: "x".repeat(2001) }, "description-too-long", "description"],
    [{ addLinks: "https://youtu.be/dQw4w9WgXcQ\nhttps://example.com/video" }, "video-link-invalid", "addLinks"],
    [{ videos: [video("youtube", "<script>")] }, "video-invalid", "videos"],
    [{ videos: [video("dailymotion", "x7tgad0")] }, "video-invalid", "videos"],
    [{ videos: [video("youtube", "dQw4w9WgXcQ", { title: "x".repeat(201) })] }, "video-invalid", "videos"],
    [{ videos: [video("youtube", "dQw4w9WgXcQ", { captions: "00000000-0000-0000-0000-000000000000" })] }, "video-captions-invalid", "videos"],
    [{ addLinks: Array.from({ length: 201 }, (_, i) => `https://vimeo.com/${i + 1}`).join("\n") }, "gallery-too-many-videos", "videos"],
  ])("refuse %#", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Videos", date: "1979-12-10" });
    await expect(saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form(change))).rejects.toMatchObject({ code, field });
  });

  it("refuse every problem in a form at once, saying which video is at fault", async () => {
    const { editor, artist } = await givenTeam();
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Videos", date: "1979-12-10" });
    await expect(
      saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ title: "", date: "1979-02-30", videos: [video("youtube", "dQw4w9WgXcQ"), video("youtube", "<script>")] })),
    ).rejects.toMatchObject({
      problems: [
        { field: "title", code: "title-missing" },
        { field: "date", code: "gallery-date-invalid" },
        { field: "videos", code: "video-invalid", detail: "2" },
      ],
    });
  });

  it("give each video an optional date, refusing one that is not a real day and naming the video", async () => {
    const { editor, artist } = await givenTeam();
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Promos", date: "1979-12-10" });
    await saveVideoGalleryDraft(
      db,
      editor,
      artist.id,
      gallery.id,
      form({ videos: [video("youtube", "dQw4w9WgXcQ", { date: " 1980-03-01 " }), video("vimeo", "76979871")] }),
    );
    await givenPublishable(db, "video-gallery", artist.id, gallery.id);
    await publishVideoGallery(db, editor, artist.id, gallery.id);
    const live = await liveVideoGallery(db, artist.id, { id: gallery.id });
    expect(live?.videos.map((v) => v.date)).toEqual(["1980-03-01", ""]);

    await expect(
      saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ videos: [video("vimeo", "76979871"), video("youtube", "dQw4w9WgXcQ", { date: "1980-02-30" })] })),
    ).rejects.toMatchObject({ code: "video-date-invalid", field: "videos", detail: "2" });
  });

  it("are for Editors and owners only, and can be deleted while uploaded videos stay in the library", async () => {
    const { editor, designer, artist, file } = await givenTeam();
    const upload = await file(artist.id, "kept.mp4", MP4, "video/mp4");
    await expect(createVideoGallery(db, designer, artist.id, { title: "No", date: "1979-12-10" })).rejects.toMatchObject({ code: "not-permitted" });
    const gallery = await createVideoGallery(db, editor, artist.id, { title: "Videos", date: "1979-12-10" });
    await saveVideoGalleryDraft(db, editor, artist.id, gallery.id, form({ addUploads: [upload.id] }));
    await deleteVideoGallery(db, editor, artist.id, gallery.id);
    await expect(editableVideoGallery(db, editor, artist.id, gallery.id)).rejects.toMatchObject({ code: "video-gallery-not-found" });
    expect((await mediaWithUsage(db, editor, artist.id, upload.id)).item.id).toBe(upload.id);
  });
});
