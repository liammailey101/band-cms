import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { artistProfiles, gigs, media, newsPosts, photoGalleries, releases, songs, videoGalleries } from "../db/schema";
import { diskStorage, mediaKeys, type MediaStorage } from "../media/storage";
import { setLogSink } from "../observability/log";
import { loadMigration } from "./load";
import { migrationId, planMigration } from "./plan";
import type { UndertonesSnapshot } from "./source";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-undertones-")));
  setLogSink(() => {});
});

const photo = async () => new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: "#224488" } }).jpeg().toBuffer());
const paragraph = (t: string) => ({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: t }] }] } });

function undertones(): UndertonesSnapshot {
  return {
    media: [
      { id: 1, filename: "stage.jpg", alt: "The band on stage", caption: "Ulster Hall", credit: "Photo: Larry Doherty" },
      { id: 2, filename: "sleeve.jpg", alt: "The sleeve", caption: null, credit: null },
      { id: 3, filename: "missing.jpg", alt: "Not on disk", caption: null, credit: null },
    ],
    articles: [
      { id: 1, title: "New dates", slug: "new-dates", status: "published", date: "2026-11-02T09:30:00.000Z", excerpt: "More shows", body: paragraph("Hello"), coverImageId: 1, authorName: "Vinny Cunningham", category: "news", createdAt: "2026-10-01T00:00:00.000Z" },
      { id: 2, title: "Unfinished", slug: "unfinished", status: "draft", date: null, excerpt: null, body: null, coverImageId: null, authorName: null, category: "news", createdAt: "2026-10-01T00:00:00.000Z" },
      { id: 3, title: "Lost cover", slug: "lost-cover", status: "published", date: "2026-10-01T09:30:00.000Z", excerpt: null, body: null, coverImageId: 3, authorName: null, category: "news", createdAt: "2026-10-01T00:00:00.000Z" },
    ],
    shows: [
      { id: 9, date: "1979-10-23T12:00:00.000Z", venue: "Ulster Hall", city: "Belfast", country: "Northern Ireland", slug: "1979-10-23-ulster-hall-belfast", ticketUrl: null, showStatus: "past", support: "Rudi", notes: null, status: "published", createdAt: "2026-12-01T10:00:00.000Z" },
    ],
    releases: [
      {
        id: 4,
        title: "Teenage Kicks",
        slug: "teenage-kicks",
        status: "published",
        releaseDate: "1978-09-21T00:00:00.000Z",
        type: "ep",
        recordLabel: "Good Vibrations",
        coverArtId: 2,
        player: null,
        story: paragraph("Recorded in Belfast."),
        credits: "",
        createdAt: "2026-12-01T10:00:00.000Z",
        streamingLinks: [],
        tracks: [{ title: null, song: { title: "Teenage Kicks", lyricsPlain: "Are teenage dreams so hard to beat?", lyrics: null, publishLyrics: true, writers: null, about: null } }],
      },
    ],
    albums: [{ id: 20, title: "Derry 1977", slug: "derry-1977", status: "published", description: "Early days", coverPhotoId: null, createdAt: "2026-12-06T20:37:53.734Z", photoIds: [1, 2] }],
    videoSections: [
      {
        id: 10,
        title: "Interviews",
        slug: "interviews",
        status: "published",
        description: "The band talking",
        createdAt: "2026-12-06T20:39:50.801Z",
        videos: [{ id: 83, title: "1979", youtubeUrl: "https://www.youtube.com/watch?v=o0a9A-iHpdg", description: null, date: "1979-12-10T12:00:00.000Z" }],
      },
    ],
    looseVideos: [],
    socialLinks: [{ platform: "Instagram", url: "https://www.instagram.com/theundertones.official" }],
    pressPhotoIds: [1],
    songs: [{ id: 7, title: "Teenage Kicks", slug: "teenage-kicks", lyricsPlain: "Are teenage dreams so hard to beat?", lyrics: null, publishLyrics: true, writers: "John O'Neill", about: "Written in 1977.", createdAt: "2026-12-01T10:00:00.000Z" }],
    unread: { members: 0, memories: null, creditUrls: 0, presales: 0, liveReviews: 0, photoAlbums: 0, pressKitFiles: 0, legalPages: 0 },
  };
}

async function given() {
  const workspace = await givenWorkspace(db);
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const files: Record<string, Uint8Array> = { "stage.jpg": await photo(), "sleeve.jpg": await photo() };
  const readMediaFile = async (filename: string) => files[filename] ?? null;
  return { artist, readMediaFile };
}

describe("loading the Undertones into Band CMS", () => {
  it("adds media with resized copies and alt text, and live Content dated as on the old site", async () => {
    const { artist, readMediaFile } = await given();
    const result = await loadMigration(db, artist.id, planMigration(artist.id, undertones()), { storage, readMediaFile });

    const stage = migrationId(artist.id, "media", 1);
    const [item] = await db.select().from(media).where(eq(media.id, stage));
    expect(item).toMatchObject({ artistId: artist.id, kind: "image", filename: "stage.jpg", title: "stage", altText: "The band on stage", width: 800 });
    expect(item.variants.length).toBeGreaterThan(0);
    expect(await storage.get(mediaKeys.original(artist.id, stage))).not.toBeNull();

    const posts = await db.select().from(newsPosts).where(eq(newsPosts.artistId, artist.id));
    const live = posts.find((p) => p.slug === "new-dates")!;
    expect(live).toMatchObject({ title: "New dates", author: "Vinny Cunningham", summary: "More shows", body: [{ type: "paragraph", text: "Hello" }], coverImage: stage, draft: null });
    expect(live.publishedAt).toEqual(new Date("2026-11-02T09:30:00.000Z"));
    const draft = posts.find((p) => p.slug === "unfinished")!;
    expect(draft.publishedAt).toBeNull();
    expect(draft.draft).toMatchObject({ title: "Unfinished", slug: "unfinished" });

    const [gig] = await db.select().from(gigs).where(eq(gigs.artistId, artist.id));
    expect(gig).toMatchObject({ date: "1979-10-23", venue: "Ulster Hall", supportActs: ["Rudi"], draft: null });
    const [release] = await db.select().from(releases).where(eq(releases.artistId, artist.id));
    expect(release).toMatchObject({ type: "ep", releaseDate: "1978-09-21", artwork: migrationId(artist.id, "media", 2), tracks: [{ title: "Teenage Kicks", length: null, lyrics: "Are teenage dreams so hard to beat?" }] });
    const [gallery] = await db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artist.id));
    expect(gallery).toMatchObject({ description: "Early days", listPosition: 1 });
    expect(gallery.photos).toEqual([
      { media: stage, caption: "Ulster Hall", credit: "Photo: Larry Doherty" },
      { media: migrationId(artist.id, "media", 2), caption: "", credit: "" },
    ]);
    const [videos] = await db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artist.id));
    expect(videos.videos).toEqual([{ source: "youtube", ref: "o0a9A-iHpdg", title: "1979", description: "", date: "1979-12-10", captions: null }]);
    expect(videos.listPosition).toBe(1);
    const [profile] = await db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artist.id));
    expect(profile).toMatchObject({ socialLinks: [{ label: "Instagram", url: "https://www.instagram.com/theundertones.official" }], pressPhotos: [stage] });

    const [song] = await db.select().from(songs).where(eq(songs.artistId, artist.id));
    expect(song).toMatchObject({ slug: "teenage-kicks", writers: "John O'Neill", notes: [{ type: "paragraph", text: "Written in 1977." }], lyrics: "Are teenage dreams so hard to beat?", draft: null });
    expect(song.publishedAt).toEqual(new Date("2026-12-01T10:00:00.000Z"));

    expect(result.added).toMatchObject({ media: 2, news: 2, gigs: 1, releases: 1, songs: 1, photoGalleries: 1, videoGalleries: 1, profile: 1 });
  });

  it("lists what it could not carry, and carries the rest", async () => {
    const { artist, readMediaFile } = await given();
    const result = await loadMigration(db, artist.id, planMigration(artist.id, undertones()), { storage, readMediaFile });
    expect(result.failed).toEqual([
      { kind: "media", sourceId: 3, name: "missing.jpg", reason: "file not found" },
      { kind: "news", sourceId: 3, name: "lost-cover", reason: "media-not-found" },
    ]);
  });

  it("adds nothing twice when run again", async () => {
    const { artist, readMediaFile } = await given();
    const plan = planMigration(artist.id, undertones());
    await loadMigration(db, artist.id, plan, { storage, readMediaFile });
    await db.update(gigs).set({ venue: "Edited by hand" }).where(eq(gigs.artistId, artist.id));

    const again = await loadMigration(db, artist.id, plan, { storage, readMediaFile });

    expect(again.added).toMatchObject({ media: 0, news: 0, gigs: 0, releases: 0, photoGalleries: 0, videoGalleries: 0, profile: 0 });
    expect(again.alreadyThere).toMatchObject({ media: 2, news: 2, gigs: 1, releases: 1, songs: 1, photoGalleries: 1, videoGalleries: 1, profile: 1 });
    expect(await db.select().from(gigs).where(eq(gigs.artistId, artist.id))).toEqual([expect.objectContaining({ venue: "Edited by hand" })]);
    expect(await db.select().from(newsPosts).where(eq(newsPosts.artistId, artist.id))).toHaveLength(2);
  });

  it("fills in link addresses on News posts carried before links could be, unless the words were changed since", async () => {
    const { artist, readMediaFile } = await given();
    const source = undertones();
    const linked = (...words: object[]) => ({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "Read " }, { type: "link", fields: { url: "https://www.bbc.co.uk/news" }, children: words }] }] } });
    source.articles[0].body = linked({ type: "text", text: "the" }, { type: "linebreak" }, { type: "text", text: "review" });
    source.articles[1].body = linked({ type: "text", text: "the draft" });
    const plan = planMigration(artist.id, source);
    await loadMigration(db, artist.id, plan, { storage, readMediaFile });
    // As the first run left them, before links: the words, as they were, without the address.
    const live = migrationId(artist.id, "news", 1);
    const draft = migrationId(artist.id, "news", 2);
    await db.update(newsPosts).set({ body: [{ type: "paragraph", text: "Read the\nreview" }] }).where(eq(newsPosts.id, live));
    const [unfinished] = await db.select().from(newsPosts).where(eq(newsPosts.id, draft));
    await db.update(newsPosts).set({ body: [{ type: "paragraph", text: "Read the draft" }], draft: { ...unfinished.draft!, body: [{ type: "paragraph", text: "Read the draft, edited" }] } }).where(eq(newsPosts.id, draft));

    const again = await loadMigration(db, artist.id, plan, { storage, readMediaFile });

    const [post] = await db.select().from(newsPosts).where(eq(newsPosts.id, live));
    expect(post.body).toEqual([{ type: "paragraph", text: "Read [the review](https://www.bbc.co.uk/news)" }]);
    const [kept] = await db.select().from(newsPosts).where(eq(newsPosts.id, draft));
    expect(kept.body).toEqual([{ type: "paragraph", text: "Read [the draft](https://www.bbc.co.uk/news)" }]);
    expect(kept.draft!.body).toEqual([{ type: "paragraph", text: "Read the draft, edited" }]);
    expect(again).toMatchObject({ addressesFilledIn: 2, addressesNotFilledIn: [], failed: [expect.objectContaining({ name: "missing.jpg" }), expect.objectContaining({ name: "lost-cover" })] });

    await db.update(newsPosts).set({ body: [{ type: "paragraph", text: "Rewritten" }] }).where(eq(newsPosts.id, live));
    const third = await loadMigration(db, artist.id, plan, { storage, readMediaFile });
    expect(third).toMatchObject({ addressesFilledIn: 0, addressesNotFilledIn: ["new-dates"] });
  });

  it("fills in authors, album descriptions, video dates and gallery order on items carried before they could be, where still empty", async () => {
    const { artist, readMediaFile } = await given();
    const plan = planMigration(artist.id, undertones());
    await loadMigration(db, artist.id, plan, { storage, readMediaFile });
    // As an earlier run left them, before these fields existed.
    await db.update(newsPosts).set({ author: "" }).where(eq(newsPosts.artistId, artist.id));
    const [unfinished] = await db.select().from(newsPosts).where(eq(newsPosts.slug, "unfinished"));
    await db.update(newsPosts).set({ author: "Edited by hand", draft: { ...unfinished.draft!, author: undefined } }).where(eq(newsPosts.id, unfinished.id));
    await db.update(photoGalleries).set({ description: "", listPosition: null }).where(eq(photoGalleries.artistId, artist.id));
    const [videos] = await db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artist.id));
    await db.update(videoGalleries).set({ videos: videos.videos.map(({ date: _, ...v }) => v), listPosition: null }).where(eq(videoGalleries.id, videos.id));

    const again = await loadMigration(db, artist.id, plan, { storage, readMediaFile });

    const posts = await db.select().from(newsPosts).where(eq(newsPosts.artistId, artist.id));
    expect(posts.find((p) => p.slug === "new-dates")!.author).toBe("Vinny Cunningham");
    expect(posts.find((p) => p.slug === "unfinished")!.author).toBe("Edited by hand");
    const [gallery] = await db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artist.id));
    expect(gallery).toMatchObject({ description: "Early days", listPosition: 1 });
    const [filled] = await db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artist.id));
    expect(filled.videos[0].date).toBe("1979-12-10");
    expect(filled.listPosition).toBe(1);
    expect(again.filledIn).toEqual({ authors: 1, descriptions: 1, videoDates: 1, galleryOrder: 2 });
  });

  it("leaves a gallery order Editors have set", async () => {
    const { artist, readMediaFile } = await given();
    const plan = planMigration(artist.id, undertones());
    await loadMigration(db, artist.id, plan, { storage, readMediaFile });
    await db.update(photoGalleries).set({ listPosition: 5 }).where(eq(photoGalleries.artistId, artist.id));

    const again = await loadMigration(db, artist.id, plan, { storage, readMediaFile });

    const [gallery] = await db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artist.id));
    expect(gallery.listPosition).toBe(5);
    expect(again.filledIn.galleryOrder).toBe(0);
  });

  it("fills an Artist profile Staff have started only where it is empty", async () => {
    const { artist, readMediaFile } = await given();
    await db.insert(artistProfiles).values({ artistId: artist.id, shortBio: "From Derry", socialLinks: [{ label: "Bandcamp", url: "https://undertones.bandcamp.com" }] });

    const result = await loadMigration(db, artist.id, planMigration(artist.id, undertones()), { storage, readMediaFile });

    const [profile] = await db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artist.id));
    expect(profile).toMatchObject({ shortBio: "From Derry", socialLinks: [{ label: "Bandcamp", url: "https://undertones.bandcamp.com" }], pressPhotos: [migrationId(artist.id, "media", 1)] });
    expect(result.added.profile).toBe(1);
  });
});
