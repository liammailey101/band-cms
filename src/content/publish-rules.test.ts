import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenWorkspace } from "../../tests/fixtures";
import type { GigDraft, NewsPostDraft, PhotoGalleryDraft, ReleaseDraft, SongDraft, VideoGalleryDraft } from "../db/schema";
import { GIG_RULES, NEWS_RULES, PHOTO_GALLERY_RULES, publishProblemsOf, RELEASE_RULES, SONG_RULES, VIDEO_GALLERY_RULES, type PublishRules } from "./publish-rules";

const db = useTestDb({ beforeEach, afterAll });

async function givenArtistId() {
  const workspace = await givenWorkspace(db);
  return (await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" })).id;
}

/** The problems (field and code) a Draft has, or [] when it can be published. */
async function problemsOf<Draft>(artistId: string, rules: PublishRules<Draft>, draft: Draft) {
  return ((await publishProblemsOf(db, artistId, rules, [{ id: "x", draft }])).get("x") ?? []).map(({ field, code }) => [field, code]);
}

const news = (input: Partial<NewsPostDraft>): NewsPostDraft => ({ slug: "a", title: "A", summary: "", body: [], coverImage: null, tags: [], ...input });
const gig = (input: Partial<GigDraft>): GigDraft => ({
  slug: "a", date: "2027-01-09", time: null, venue: "Ulster Hall", city: "Belfast", country: "UK", ticketUrl: null, status: "sold-out", supportActs: [], setList: [], galleryUrl: null, ...input,
});
const release = (input: Partial<ReleaseDraft>): ReleaseDraft => ({
  slug: "a", title: "A", type: "album", releaseDate: "1979-05-13", label: "", artwork: null, tracks: [], streamingLinks: {}, buyLinks: [], smartLink: null, preSaveLink: null, story: [], credits: "", personnel: [], ...input,
});
const paragraph = (text: string) => ({ type: "paragraph", text });

describe("what each Content type needs to be published (#121)", () => {
  it("News: text and a cover photo, described and tagged, and any photo in the text too", async () => {
    const artistId = await givenArtistId();
    const ready = await givenPhoto(db, artistId);
    const undescribed = await givenPhoto(db, artistId, { altText: null });
    const untagged = await givenPhoto(db, artistId, { tagged: false });
    expect(await problemsOf(artistId, NEWS_RULES, news({}))).toEqual([
      ["body", "news-body-missing"],
      ["coverImage", "news-cover-missing"],
    ]);
    expect(await problemsOf(artistId, NEWS_RULES, news({ body: [paragraph("Out now.")], coverImage: ready.id }))).toEqual([]);
    expect(await problemsOf(artistId, NEWS_RULES, news({ body: [paragraph("Out now."), { type: "image", media: untagged.id }], coverImage: undescribed.id }))).toEqual([
      ["coverImage", "image-needs-alt"],
      ["body", "media-needs-tag"],
    ]);
  });

  it("Gigs: date, venue, town and country, and a ticket link while On sale", async () => {
    const artistId = await givenArtistId();
    expect(await problemsOf(artistId, GIG_RULES, gig({}))).toEqual([]);
    expect(await problemsOf(artistId, GIG_RULES, gig({ venue: " ", city: "", country: "", status: "on-sale" }))).toEqual([
      ["venue", "gig-venue-missing"],
      ["city", "gig-city-missing"],
      ["country", "gig-country-missing"],
      ["ticketUrl", "gig-ticket-link-missing"],
    ]);
    expect(await problemsOf(artistId, GIG_RULES, gig({ status: "on-sale", ticketUrl: "https://tickets.example" }))).toEqual([]);
  });

  it("Releases: artwork, described and tagged, and at least one track", async () => {
    const artistId = await givenArtistId();
    const artwork = await givenPhoto(db, artistId);
    expect(await problemsOf(artistId, RELEASE_RULES, release({}))).toEqual([
      ["artwork", "release-artwork-missing"],
      ["tracks", "release-tracks-missing"],
    ]);
    expect(await problemsOf(artistId, RELEASE_RULES, release({ artwork: artwork.id, tracks: [{ title: "Here Comes the Summer", length: null, lyrics: "" }] }))).toEqual([]);
  });

  it("Photo galleries: at least one photo, every one described and tagged", async () => {
    const artistId = await givenArtistId();
    const ready = await givenPhoto(db, artistId);
    const untagged = await givenPhoto(db, artistId, { tagged: false });
    const gallery = (photos: string[]): PhotoGalleryDraft => ({ slug: "a", title: "A", date: "1979-12-10", cover: null, photos: photos.map((media) => ({ media, caption: "", credit: "" })) });
    expect(await problemsOf(artistId, PHOTO_GALLERY_RULES, gallery([]))).toEqual([["photos", "gallery-photos-missing"]]);
    expect(await problemsOf(artistId, PHOTO_GALLERY_RULES, gallery([ready.id]))).toEqual([]);
    expect(await problemsOf(artistId, PHOTO_GALLERY_RULES, gallery([ready.id, untagged.id]))).toEqual([["photos", "media-needs-tag"]]);
  });

  it("Video galleries: at least one video, uploads with captions and a tag", async () => {
    const artistId = await givenArtistId();
    const upload = await givenPhoto(db, artistId, { kind: "video", tagged: false });
    const gallery = (videos: VideoGalleryDraft["videos"]): VideoGalleryDraft => ({ slug: "a", title: "A", date: "1979-12-10", description: "", cover: null, videos });
    expect(await problemsOf(artistId, VIDEO_GALLERY_RULES, gallery([]))).toEqual([["videos", "gallery-videos-missing"]]);
    expect(await problemsOf(artistId, VIDEO_GALLERY_RULES, gallery([{ source: "youtube", ref: "dQw4w9WgXcQ", title: "", description: "", captions: null }]))).toEqual([]);
    expect(await problemsOf(artistId, VIDEO_GALLERY_RULES, gallery([{ source: "upload", ref: upload.id, title: "", description: "", captions: null }]))).toEqual([
      ["videos", "video-needs-captions"],
      ["videos", "media-needs-tag"],
    ]);
  });

  it("Songs: only the title (the Draft has it), and any photo in the notes described and tagged", async () => {
    const artistId = await givenArtistId();
    const undescribed = await givenPhoto(db, artistId, { altText: null });
    const song = (notes: unknown[]): SongDraft => ({ slug: "a", title: "A", writers: "", notes, lyrics: "" });
    expect(await problemsOf(artistId, SONG_RULES, song([]))).toEqual([]);
    expect(await problemsOf(artistId, SONG_RULES, song([{ type: "image", media: undescribed.id }]))).toEqual([["notes", "image-needs-alt"]]);
  });
});
