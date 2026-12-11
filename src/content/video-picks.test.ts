import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { videoGalleries, type GalleryVideo } from "../db/schema";
import { badPickLines, isLiveYouTubeVideo, liveGalleryVideos, pickLinks, pickVideos, type PickableVideo } from "./video-picks";

const db = useTestDb({ beforeEach, afterAll });

const yt = (ref: string, change: Partial<GalleryVideo> = {}): GalleryVideo => ({ source: "youtube", ref, title: `Video ${ref}`, description: "", captions: null, ...change });
const published = new Date("2026-01-01T00:00:00Z");

async function givenArtists() {
  const workspace = await givenWorkspace(db);
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  return { artist, other };
}

describe("liveGalleryVideos", () => {
  it("lists YouTube and Vimeo videos of published galleries, newest first, once each", async () => {
    const { artist, other } = await givenArtists();
    await db.insert(videoGalleries).values([
      {
        artistId: artist.id,
        slug: "tv",
        title: "On TV",
        date: "1979-01-01",
        publishedAt: published,
        videos: [yt("aaaaaaaaaaa"), yt("bbbbbbbbbbb", { date: "1983-05-01" }), { source: "upload", ref: crypto.randomUUID(), title: "Upload", description: "", captions: null }],
      },
      { artistId: artist.id, slug: "live", title: "Live", date: "1980-06-01", publishedAt: published, videos: [{ source: "vimeo", ref: "123456", title: "", description: "Filmed", captions: null }, yt("aaaaaaaaaaa", { title: "Again" })] },
      { artistId: artist.id, slug: "draft", title: "Draft", date: "2020-01-01", videos: [yt("ccccccccccc")] },
      { artistId: other.id, slug: "theirs", title: "Theirs", date: "2021-01-01", publishedAt: published, videos: [yt("ddddddddddd")] },
    ]);

    const videos = await liveGalleryVideos(db, artist.id);

    expect(videos.map((v) => [v.source, v.ref, v.title, v.date])).toEqual([
      ["youtube", "bbbbbbbbbbb", "Video bbbbbbbbbbb", "1983-05-01"],
      ["vimeo", "123456", "Live: video 1", ""],
      ["youtube", "aaaaaaaaaaa", "Again", ""],
    ]);
  });
});

describe("pickVideos", () => {
  const videos: PickableVideo[] = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"].map((ref) => ({ source: "youtube", ref, title: ref, description: "", date: "" }));

  it("shows the newest few when nothing is picked", () => {
    expect(pickVideos(videos, "", 3).map((v) => v.ref)).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]);
  });

  it("shows picked videos in their order, skipping links to videos in no published gallery", () => {
    const picks = "https://youtu.be/ddddddddddd\nhttps://www.youtube.com/watch?v=zzzzzzzzzzz\n\nhttps://www.youtube.com/watch?v=bbbbbbbbbbb";
    expect(pickVideos(videos, picks, 3).map((v) => v.ref)).toEqual(["ddddddddddd", "bbbbbbbbbbb"]);
    // However many are picked: the count is for the newest.
    expect(pickVideos(videos, "youtu.be/aaaaaaaaaaa\nyoutu.be/bbbbbbbbbbb\nyoutu.be/ccccccccccc", 1)).toHaveLength(3);
  });

  it("falls back to the newest when no pick is found", () => {
    expect(pickVideos(videos, "https://youtu.be/zzzzzzzzzzz", 2).map((v) => v.ref)).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  });

  it("reads one link a line, once each, and names the lines that are not video links", () => {
    expect(pickLinks("youtu.be/aaaaaaaaaaa\n https://youtu.be/aaaaaaaaaaa \nhttps://vimeo.com/123")).toEqual([
      { source: "youtube", ref: "aaaaaaaaaaa" },
      { source: "vimeo", ref: "123" },
    ]);
    expect(badPickLines("youtu.be/aaaaaaaaaaa\n\nhttps://example.com/video")).toEqual(["https://example.com/video"]);
  });
});

describe("isLiveYouTubeVideo", () => {
  it("is true only for a YouTube video in one of the Artist's published galleries", async () => {
    const { artist, other } = await givenArtists();
    await db.insert(videoGalleries).values([
      { artistId: artist.id, slug: "tv", title: "On TV", date: "1979-01-01", publishedAt: published, videos: [yt("aaaaaaaaaaa")] },
      { artistId: artist.id, slug: "draft", title: "Draft", date: "1979-01-01", videos: [yt("bbbbbbbbbbb")] },
    ]);

    expect(await isLiveYouTubeVideo(db, artist.id, "aaaaaaaaaaa")).toBe(true);
    expect(await isLiveYouTubeVideo(db, artist.id, "bbbbbbbbbbb")).toBe(false);
    expect(await isLiveYouTubeVideo(db, other.id, "aaaaaaaaaaa")).toBe(false);
  });
});
