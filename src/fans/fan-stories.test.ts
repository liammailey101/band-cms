import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { artistRoles, fans, gigs, sites } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import {
  approveFanStory,
  approvedFanStories,
  declineFanStory,
  deleteFanStory,
  FAN_STORY_LIMITS,
  fanStoryForStaff,
  fanStoryQueue,
  readFanStoryPhoto,
  submitFanStory,
  type FanStorySubmission,
} from "./fan-stories";
import type { FanSite } from "./fan-sign-in";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
let workspaceId: string;
let site: FanSite;
let fanId: string;

async function photo(name = "gig.jpg") {
  // Carries GPS-style EXIF metadata that must not survive.
  const bytes = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#225588" } })
    .withExif({ IFD0: { Copyright: "secret" } })
    .jpeg()
    .toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

function story(overrides: Partial<FanStorySubmission> = {}): FanStorySubmission {
  return { authorName: "Sam", title: "My first gig", body: "Belfast, 1979.\n\nUnforgettable.", gigId: "", photos: [], ...overrides };
}

const submit = (s: FanStorySubmission, at?: Date) => submitFanStory(db, { site, fan: { id: fanId }, story: s, now: at }, { storage });

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-stories-")));
  workspaceId = (await givenWorkspace(db)).id;
  const artist = await givenArtist(db, { workspaceId, name: "The Undertones" });
  const [row] = await db.insert(sites).values({ artistId: artist.id, name: "Main", subdomain: "undertones" }).returning();
  site = { id: row.id, artistId: artist.id };
  const [fan] = await db.insert(fans).values({ artistId: artist.id, email: "fan@example.com", memberNumber: 1 }).returning();
  fanId = fan.id;
});

describe("sending a story", () => {
  it("keeps a story with photos, as resized copies without their metadata, waiting for Approval", async () => {
    const result = await submit(story({ photos: [{ file: await photo(), altText: "The crowd at the Ulster Hall" }] }));
    expect(result.ok).toBe(true);
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const review = await fanStoryForStaff(db, owner, site.artistId, (result as { storyId: string }).storyId);
    expect(review).toMatchObject({ status: "pending", authorName: "Sam", title: "My first gig" });
    expect(review.photos).toHaveLength(1);
    const copy = await readFanStoryPhoto(db, site.artistId, review.photos[0].id, "w640.webp", { storage, approvedOnly: false });
    const meta = await sharp(copy!).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("links a story to one of the Artist's published Gigs only", async () => {
    const [published] = await db.insert(gigs).values({ artistId: site.artistId, slug: "belfast", date: "1979-01-01", venue: "Ulster Hall", city: "Belfast", publishedAt: new Date() }).returning();
    const [draftOnly] = await db.insert(gigs).values({ artistId: site.artistId, slug: "derry", date: "1979-02-01", venue: "Casbah", city: "Derry" }).returning();
    expect((await submit(story({ gigId: draftOnly.id }))).ok).toBe(false);
    expect(await submit(story({ gigId: "not-a-gig" }))).toEqual({ ok: false, problem: "gig" });
    expect((await submit(story({ gigId: published.id }))).ok).toBe(true);
    // Only Gigs that have happened, as the form offers.
    const [upcoming] = await db.insert(gigs).values({ artistId: site.artistId, slug: "next-year", date: "2099-01-01", venue: "Somewhere", city: "Belfast", publishedAt: new Date() }).returning();
    expect(await submit(story({ gigId: upcoming.id }))).toEqual({ ok: false, problem: "gig" });
  });

  it("refuses missing text, photos with no description, files that aren't images, too many photos, and too many stories a day", async () => {
    expect(await submit(story({ authorName: " " }))).toEqual({ ok: false, problem: "author-name" });
    expect(await submit(story({ title: "" }))).toEqual({ ok: false, problem: "title" });
    expect(await submit(story({ body: "x".repeat(FAN_STORY_LIMITS.body + 1) }))).toEqual({ ok: false, problem: "body" });
    expect(await submit(story({ photos: [{ file: await photo(), altText: " " }] }))).toEqual({ ok: false, problem: "photo-alt", photo: 1 });
    // The photo at fault is named by its place in the form, gaps and all.
    const empty = new File([], "");
    expect(await submit(story({ photos: [{ file: empty, altText: "" }], ...{} }))).toMatchObject({ ok: true });
    expect(await submit(story({ photos: [{ file: await photo(), altText: "Fine" }, { file: empty, altText: "" }, { file: await photo(), altText: "" }] }))).toEqual({
      ok: false,
      problem: "photo-alt",
      photo: 3,
    });
    const notImage = new File([new TextEncoder().encode("%PDF-1.4 not a photo")], "x.pdf");
    expect(await submit(story({ photos: [{ file: notImage, altText: "A document" }] }))).toEqual({ ok: false, problem: "photo", photo: 1 });
    const five = await Promise.all(Array.from({ length: 5 }, async () => ({ file: await photo(), altText: "A photo" })));
    expect(await submit(story({ photos: five }))).toEqual({ ok: false, problem: "too-many-photos" });

    const now = new Date();
    for (let i = 1; i < FAN_STORY_LIMITS.perDay; i++) expect((await submit(story(), now)).ok).toBe(true);
    expect(await submit(story(), now)).toEqual({ ok: false, problem: "limit" });
  });
});

describe("approving stories", () => {
  it("queues them for owners and Editors, shows only approved ones on Sites, and serves photos only once approved", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const designer = await givenStaff(db, { workspaceId, email: "designer@example.com" });
    await db.insert(artistRoles).values({ artistId: site.artistId, staffId: designer.id, role: "designer" });
    const first = (await submit(story({ title: "First", photos: [{ file: await photo(), altText: "A photo" }] }))) as { storyId: string };
    const second = (await submit(story({ title: "Second" }))) as { storyId: string };

    expect((await fanStoryQueue(db, owner)).items.map((s) => s.title)).toEqual(["First", "Second"]);
    expect((await fanStoryQueue(db, designer)).items).toEqual([]);
    await expect(approveFanStory(db, designer, site.artistId, first.storyId)).rejects.toMatchObject({ code: "not-permitted" });
    expect((await approvedFanStories(db, site.artistId, { limit: 10, offset: 0 })).total).toBe(0);

    const review = await fanStoryForStaff(db, owner, site.artistId, first.storyId);
    expect(await readFanStoryPhoto(db, site.artistId, review.photos[0].id, "w640.webp", { storage, approvedOnly: true })).toBeNull();
    await approveFanStory(db, owner, site.artistId, first.storyId);
    await declineFanStory(db, owner, site.artistId, second.storyId);

    const shown = await approvedFanStories(db, site.artistId, { limit: 10, offset: 0 });
    expect(shown.stories.map((s) => s.title)).toEqual(["First"]);
    expect(shown.stories[0].photos).toHaveLength(1);
    expect(await readFanStoryPhoto(db, site.artistId, review.photos[0].id, "w640.webp", { storage, approvedOnly: true })).not.toBeNull();
    expect((await fanStoryQueue(db, owner)).items).toEqual([]);

    // Taken down: gone from Sites, photos too.
    await declineFanStory(db, owner, site.artistId, first.storyId);
    expect((await approvedFanStories(db, site.artistId, { limit: 10, offset: 0 })).total).toBe(0);
    expect(await readFanStoryPhoto(db, site.artistId, review.photos[0].id, "w640.webp", { storage, approvedOnly: true })).toBeNull();
  });

  it("deletes a story and its photo files, and never finds another Artist's story", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const other = await givenArtist(db, { workspaceId, name: "Other Band" });
    const sent = (await submit(story({ photos: [{ file: await photo(), altText: "A photo" }] }))) as { storyId: string };
    const review = await fanStoryForStaff(db, owner, site.artistId, sent.storyId);
    await expect(fanStoryForStaff(db, owner, other.id, sent.storyId)).rejects.toMatchObject({ code: "fan-story-not-found" });
    await expect(readFanStoryPhoto(db, other.id, review.photos[0].id, "w640.webp", { storage, approvedOnly: false })).resolves.toBeNull();

    await deleteFanStory(db, owner, site.artistId, sent.storyId, { storage });
    await expect(fanStoryForStaff(db, owner, site.artistId, sent.storyId)).rejects.toMatchObject({ code: "fan-story-not-found" });
    expect(await storage.get(`${site.artistId}/${review.photos[0].id}/w640.webp`)).toBeNull();
  });
});
