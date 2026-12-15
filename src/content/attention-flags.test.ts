import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenPublishable, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { attentionChecks, attentionFlags, componentInstances, gigs, media, newsPosts, pages } from "../db/schema";
import { createGig, listGigs, publishGig } from "./gigs";
import { createNewsPost, listNewsPosts, publishNewsPost } from "./news";
import { retagMedia, updateMedia } from "../media/media";
import { ATTENTION_RULES_VERSION } from "./attention-flags";
import { createSite } from "../admin/artists";
import { listSitePages, pageRules } from "../page-builder/page-builder";
import { createHash } from "node:crypto";
import { CHECKS, LIMITS } from "../admin/forms/rules";
import { componentRegistry, mediaIdsOf } from "../components/registry";
import { GIG_RULES, NEWS_RULES, PHOTO_GALLERY_RULES, RELEASE_RULES, SONG_RULES, VIDEO_GALLERY_RULES } from "./publish-rules";

/** The rules each ATTENTION_RULES_VERSION was worked out under. */
const RULES_FINGERPRINTS: Record<number, string> = { 1: "8e75ec39535b5d13", 2: "0856fc536d69cf39", 3: "5f07e5b5ba6e7a32", 4: "e406a097e2282e99", 5: "e821b9399f5d9e9a", 6: "5ed1120294ab8176", 7: "e6bbf37fe2a37219", 8: "a4326720e503be87", 9: "0213c7808792f2bf", 10: "5f08ea2b2d3578ed", 11: "5ecc491c3cb8904b", 12: "b18a852144ebd8e0", 13: "c4ec5671a0837829" };

function rulesFingerprint() {
  const rules = [GIG_RULES, NEWS_RULES, PHOTO_GALLERY_RULES, RELEASE_RULES, SONG_RULES, VIDEO_GALLERY_RULES, pageRules(componentRegistry)];
  const parts = [
    ...rules.map((r) => `${r.check.toString()}${r.media.toString()}`),
    ...Object.entries(CHECKS).map(([name, check]) => `${name}${check.toString()}`),
    JSON.stringify(LIMITS),
    mediaIdsOf.toString(),
    JSON.stringify(componentRegistry.all().map((d) => [d.type, d.fields.map((f) => [f.name, f.kind, "accept" in f ? f.accept : null])])),
  ];
  // The test runner renames imports by their order in each file: the rules don't change when an import is added.
  const source = parts.join("\n").replace(/__vite_ssr_\w+?_\d+__/g, "__import__");
  return createHash("sha256").update(source).digest("hex").slice(0, 16);
}

const db = useTestDb({ beforeEach, afterAll });

async function givenOwner() {
  const workspace = await givenWorkspace(db);
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  return { workspace, artist, owner };
}

const gigInput = { slug: "", date: "2099-01-09", time: "", venue: "Ulster Hall", city: "Belfast", country: "UK", ticketUrl: "https://tickets.example", status: "on-sale", supportActs: "", setList: "", galleryUrl: "" };

describe("stored Needs attention (#155)", () => {
  it("names the rules it was worked out under: when this fails, bump ATTENTION_RULES_VERSION and add its fingerprint", () => {
    expect(rulesFingerprint()).toBe(RULES_FINGERPRINTS[ATTENTION_RULES_VERSION]);
  });

  it("keeps up with live items as they change, without working out the others again", async () => {
    const { artist, owner } = await givenOwner();
    const harp = await createGig(db, owner, artist.id, { ...gigInput, venue: "Harp Bar" });
    const hall = await createGig(db, owner, artist.id, gigInput);
    await publishGig(db, owner, artist.id, harp.id);
    await publishGig(db, owner, artist.id, hall.id);
    const attention = async () => (await listGigs(db, owner, artist.id, { filter: { status: "attention" } })).items.map((g) => g.id);

    expect(await attention()).toEqual([]);
    // As if moved across from the old site: live, on sale, with no ticket link.
    await db.update(gigs).set({ ticketUrl: null }).where(eq(gigs.id, harp.id));
    expect(await attention()).toEqual([harp.id]);
    expect(await db.select({ id: attentionFlags.sourceId }).from(attentionFlags).where(eq(attentionFlags.artistId, artist.id))).toEqual([{ id: harp.id }]);

    await db.update(gigs).set({ ticketUrl: "https://tickets.example" }).where(eq(gigs.id, harp.id));
    expect(await attention()).toEqual([]);
  });

  it("follows a photo's alt text and tags into the items that show it", async () => {
    const { artist, owner } = await givenOwner();
    const post = await createNewsPost(db, owner, artist.id, { title: "Tour" });
    await givenPublishable(db, "news", artist.id, post.id);
    await publishNewsPost(db, owner, artist.id, post.id);
    const [{ cover }] = await db.select({ cover: newsPosts.coverImage }).from(newsPosts).where(eq(newsPosts.id, post.id));
    const attention = async () => (await listNewsPosts(db, owner, artist.id, { filter: { status: "attention" } })).items.map((p) => p.id);
    expect(await attention()).toEqual([]);

    // As if from before the rules: the cover lost its alt text.
    await db.update(media).set({ altText: null }).where(eq(media.id, cover!));
    expect(await attention()).toEqual([post.id]);
    await updateMedia(db, owner, artist.id, cover!, { title: "Band photo", altText: "The band on stage", decorative: false });
    expect(await attention()).toEqual([]);

    await db.execute(sql`delete from media_item_tags where media_id = ${cover}`);
    expect(await attention()).toEqual([post.id]);
    await retagMedia(db, owner, artist.id, cover!, { add: ["live"], createSimilar: false });
    expect(await attention()).toEqual([]);
  });

  it("works everything out again after the rules change", async () => {
    const { artist, owner } = await givenOwner();
    const harp = await createGig(db, owner, artist.id, { ...gigInput, venue: "Harp Bar" });
    await publishGig(db, owner, artist.id, harp.id);
    await listGigs(db, owner, artist.id, { filter: { status: "attention" } });
    // As if the rules had been different last time, and nothing marked the Gig since.
    await db.update(gigs).set({ ticketUrl: null }).where(eq(gigs.id, harp.id));
    await db.execute(sql`delete from attention_dirty where source_id = ${harp.id}`);
    await db.update(attentionChecks).set({ rulesVersion: ATTENTION_RULES_VERSION - 1 }).where(eq(attentionChecks.artistId, artist.id));

    expect((await listGigs(db, owner, artist.id, { filter: { status: "attention" } })).items.map((g) => g.id)).toEqual([harp.id]);
  });

  it("keeps Pages too, following the media their Components show", async () => {
    const { workspace, artist, owner } = await givenOwner();
    const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "attention" });
    const photo = await givenPhoto(db, artist.id);
    const [page] = await db.insert(pages).values({ siteId: site.id, path: "/encore", title: "Encore", publishedAt: new Date() }).returning();
    await db.insert(componentInstances).values({ pageId: page.id, position: 0, type: "image", props: { image: photo.id, caption: "", width: "wide" } });
    const attention = async () => (await listSitePages(db, owner, site.id, { filter: { status: "attention" } })).items.map((p) => p.id);
    expect(await attention()).toEqual([]);

    await db.update(media).set({ altText: null }).where(eq(media.id, photo.id));
    expect(await attention()).toEqual([page.id]);
    await updateMedia(db, owner, artist.id, photo.id, { title: "Band photo", altText: "The band on stage", decorative: false });
    expect(await attention()).toEqual([]);
  });
});
