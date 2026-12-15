import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setSitePlan, whatStopsOnStandard } from "../billing/plan";
import { artistRoles, newsPosts, socialAccounts } from "../db/schema";
import type { Email } from "../email/mailer";
import { encryptSecret } from "../security/secrets";
import { SocialNetworkError } from "./network-error";
import {
  cancelScheduledSocialPost,
  changeScheduledSocialPost,
  draftText,
  LINK_IN_BIO,
  scheduledSocialPost,
  sendDueSocialPosts,
  sendSocialPost,
  setDefaultNetworks,
  socialLogFor,
  socialPanelFor,
  textForNetwork,
} from "./posts";
import type { PublishInput, SocialPublisher } from "./publisher";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");
const adminOrigin = "http://admin.bandcms.localhost:3000";

function fakePublisher(refuse: Partial<Record<string, SocialNetworkError>> = {}): SocialPublisher & { sent: PublishInput[] } {
  const sent: PublishInput[] = [];
  return {
    sent,
    async publish(input) {
      const refusal = refuse[input.network];
      if (refusal) throw refusal;
      sent.push(input);
      return { url: `https://${input.network}.test/p/${sent.length}` };
    },
  };
}

function recordingMailer() {
  const sent: Email[] = [];
  return { sent, async send(email: Email) { sent.push(email); } };
}

async function given(options: { plus?: boolean; networks?: ("facebook" | "instagram")[]; image?: boolean } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  // The default Wireframes, so the Site has Detail layouts that give items their addresses.
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  if (options.plus ?? true) await setSitePlan(db, workspace.id, site.id, "plus", null);
  for (const network of options.networks ?? ["facebook", "instagram"]) {
    await db.insert(socialAccounts).values({ artistId: artist.id, network, externalId: `${network}-1`, name: network === "facebook" ? "The Undertones" : "@theundertones", accessTokenEncrypted: encryptSecret("page-token") });
  }
  const photo = options.image === false ? null : await givenPhoto(db, artist.id);
  const [post] = await db
    .insert(newsPosts)
    .values({ artistId: artist.id, slug: "new-album", title: "New album announced", summary: "Out in March.", coverImage: photo?.id ?? null, publishedAt: new Date("2026-12-12T09:00:00Z") })
    .returning();
  const actor = { id: owner.id, workspaceId: workspace.id, isOwner: true };
  return { workspace, owner, artist, site, actor, post };
}

const send = (g: Awaited<ReturnType<typeof given>>, input: Partial<Parameters<typeof sendSocialPost>[3]> = {}, deps: Parameters<typeof sendSocialPost>[4] = { publisher: fakePublisher(), mailer: recordingMailer() }) =>
  sendSocialPost(db, g.actor, g.artist.id, { contentType: "news", itemId: g.post.id, networks: ["facebook", "instagram"], adminOrigin, ...input }, deps, { now });

describe("drafting a Social post's text", () => {
  it("is the item's title and a line about it", () => {
    expect(draftText({ title: "New album announced", about: "Out in March." })).toBe("New album announced\n\nOut in March.");
    expect(draftText({ title: "New album announced", about: "" })).toBe("New album announced");
  });

  it("ends Instagram captions with Link in bio, and keeps every network within its limit", () => {
    expect(textForNetwork("instagram", "Hello")).toBe(`Hello\n\n${LINK_IN_BIO}`);
    expect(textForNetwork("facebook", "Hello")).toBe("Hello");
    const long = textForNetwork("instagram", "x".repeat(3000));
    expect(long.length).toBe(2200);
    expect(long.endsWith(LINK_IN_BIO)).toBe(true);
  });
});

describe("the Social post panel on a publish screen", () => {
  it("ticks the Artist's default networks for an item's first publish", async () => {
    const g = await given();
    await db.update(newsPosts).set({ publishedAt: null });
    await setDefaultNetworks(db, g.actor, g.artist.id, ["facebook"]);
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, hasImage: true });
    expect(panel?.accounts.map((a) => [a.network, a.ticked])).toEqual([["facebook", true], ["instagram", false]]);
    expect(panel?.mainSiteId).toBe(g.site.id);
  });

  it("ticks nothing when publishing changes to a live or scheduled item, but does for Post again", async () => {
    const g = await given();
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now });
    expect(panel?.accounts.map((a) => a.ticked)).toEqual([false, false]);
    await db.update(newsPosts).set({ publishedAt: new Date("2026-12-20T09:00:00Z") });
    expect((await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now }))?.accounts.map((a) => a.ticked)).toEqual([false, false]);
    expect((await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, again: true }))?.accounts.map((a) => a.ticked)).toEqual([true, true]);
  });

  it("leaves Instagram unticked, with a note, for an item with no image", async () => {
    const g = await given({ image: false });
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now });
    const instagram = panel?.accounts.find((a) => a.network === "instagram");
    expect(instagram?.ticked).toBe(false);
    expect(instagram?.blocked).toMatch(/needs an image/);
  });

  it("isn't offered without a Plus Main Site or a Social account", async () => {
    const standard = await given({ plus: false });
    expect(await socialPanelFor(db, standard.actor, standard.artist.id, "news", standard.post.id, { now })).toBeNull();
  });

  it("isn't offered to an Artist contributor", async () => {
    const g = await given();
    const contributor = await givenStaff(db, { workspaceId: g.workspace.id, email: "band@mm.test" });
    await db.insert(artistRoles).values({ staffId: contributor.id, artistId: g.artist.id, role: "contributor" });
    expect(await socialPanelFor(db, { id: contributor.id, workspaceId: g.workspace.id, isOwner: false }, g.artist.id, "news", g.post.id, { now })).toBeNull();
  });
});

describe("sending a Social post", () => {
  it("posts to each network ticked, linking to the item on the Main Site, and logs it", async () => {
    const g = await given();
    const publisher = fakePublisher();
    const result = await send(g, { texts: { facebook: "Big news!" } }, { publisher, mailer: recordingMailer() });
    expect(result.sent).toEqual(["facebook", "instagram"]);
    const [facebook, instagram] = publisher.sent;
    expect(facebook).toMatchObject({ network: "facebook", externalId: "facebook-1", token: "page-token", text: "Big news!" });
    expect(facebook.link).toMatch(/^http:\/\/undertones\.bandcms\.localhost:3000\/.+new-album/);
    // Marked so Site analytics counts visits from it per post and network (#190).
    expect(new URL(facebook.link!).searchParams.get("bc_social")).toMatch(/^facebook\.[0-9a-f-]{36}$/);
    expect(instagram.text).toBe(`New album announced\n\nOut in March.\n\n${LINK_IN_BIO}`);
    expect(instagram.link).toBeNull();
    expect(instagram.imageUrl).toMatch(/^http:\/\/undertones\.bandcms\.localhost:3000\/_media\/[0-9a-f-]+\/social\.jpg$/);

    const [entry] = await socialLogFor(db, g.actor, g.artist.id);
    expect(entry).toMatchObject({ itemTitle: "New album announced", link: facebook.link!.replace(/\?bc_social=.*$/, "") });
    expect(entry.targets).toEqual([
      { network: "facebook", status: "sent", externalUrl: "https://facebook.test/p/1", failure: null, visits: 0 },
      { network: "instagram", status: "sent", externalUrl: "https://instagram.test/p/2", failure: null, visits: 0 },
    ]);
  });

  it("links to another of the Artist's Sites when Staff pick one", async () => {
    const g = await given();
    const other = await createSite(db, g.workspace.id, g.artist.id, { name: "Tour", subdomain: "undertones-tour" }, { wireframes: DEFAULT_WIREFRAMES });
    const publisher = fakePublisher();
    await send(g, { networks: ["facebook"], siteId: other.id }, { publisher, mailer: recordingMailer() });
    expect(publisher.sent[0].link).toMatch(/^http:\/\/undertones-tour\.bandcms\.localhost:3000\//);
  });

  it("records a network's refusal, carries on with the others, and emails the sender", async () => {
    const g = await given();
    const mailer = recordingMailer();
    const result = await send(g, {}, { publisher: fakePublisher({ instagram: new SocialNetworkError("refused", "The image is too small") }), mailer });
    expect(result).toMatchObject({ sent: ["facebook"], failed: ["instagram"] });
    const [entry] = await socialLogFor(db, g.actor, g.artist.id);
    expect(entry.targets[1]).toMatchObject({ network: "instagram", status: "failed", failure: "The image is too small" });
    expect(mailer.sent).toEqual([
      { kind: "social-post-failed", to: "owner@mm.test", artistName: "The Undertones", itemTitle: "New album announced", networks: ["Instagram"], link: `${adminOrigin}/midnight-mango/artists/${g.artist.id}/social#social-log` },
    ]);
  });

  it("marks the Meta accounts for connecting again when their shared token is refused", async () => {
    const g = await given();
    await send(g, { networks: ["facebook"] }, { publisher: fakePublisher({ facebook: new SocialNetworkError("auth", "Session expired") }), mailer: recordingMailer() });
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now });
    expect(panel?.accounts.map((a) => a.blocked)).toEqual([expect.stringMatching(/Connect it again/), expect.stringMatching(/Connect it again/)]);
  });

  it("fails just that network when something unexpected goes wrong, and carries on", async () => {
    const g = await given();
    const crashing: SocialPublisher = {
      async publish(input) {
        if (input.network === "facebook") throw new Error("socket hang up");
        return { url: "https://instagram.test/p/1" };
      },
    };
    const result = await send(g, {}, { publisher: crashing, mailer: recordingMailer() });
    expect(result).toMatchObject({ sent: ["instagram"], failed: ["facebook"] });
    expect((await socialLogFor(db, g.actor, g.artist.id))[0].targets[0]).toMatchObject({ status: "failed", failure: expect.stringMatching(/our side/) });
  });

  it("refuses Instagram without an image rather than calling it", async () => {
    const g = await given({ image: false });
    const publisher = fakePublisher();
    const result = await send(g, {}, { publisher, mailer: recordingMailer() });
    expect(result).toMatchObject({ sent: ["facebook"], failed: ["instagram"] });
    expect(publisher.sent.map((p) => p.network)).toEqual(["facebook"]);
  });

  it("refuses an item that isn't live, and a post with no network ticked", async () => {
    const g = await given();
    await db.update(newsPosts).set({ publishedAt: null });
    await expect(send(g)).rejects.toMatchObject({ code: "social-item-not-live" });
    await db.update(newsPosts).set({ publishedAt: now });
    await expect(send(g, { networks: [] })).rejects.toMatchObject({ code: "social-no-networks" });
  });

  it("needs the Artist's Main Site on Plus", async () => {
    const g = await given({ plus: false });
    await expect(send(g)).rejects.toMatchObject({ code: "social-needs-plus" });
  });
});

describe("scheduled Social posts and Post again", () => {
  const later = new Date("2026-12-14T09:00:00Z");

  it("waits until its time, then the job sends it once, however many runs there are", async () => {
    const g = await given();
    const publisher = fakePublisher();
    const deps = { publisher, mailer: recordingMailer() };
    const result = await send(g, { networks: ["facebook"], sendAt: later }, deps);
    expect(result).toMatchObject({ scheduled: true, sendAt: later, sent: [] });
    expect(publisher.sent).toEqual([]);

    expect(await sendDueSocialPosts(db, adminOrigin, deps, { now })).toMatchObject({ posts: 0 });
    const at = new Date(later.getTime() + 60_000);
    const [first, second] = await Promise.all([sendDueSocialPosts(db, adminOrigin, deps, { now: at }), sendDueSocialPosts(db, adminOrigin, deps, { now: at })]);
    expect(first.sent + second.sent).toBe(1);
    expect(publisher.sent).toHaveLength(1);
    expect((await socialLogFor(db, g.actor, g.artist.id))[0].targets[0]).toMatchObject({ status: "sent" });
  });

  it("posts the same item again as often as Staff like", async () => {
    const g = await given();
    const publisher = fakePublisher();
    await send(g, { networks: ["facebook"], texts: { facebook: "Tickets on sale Friday" } }, { publisher, mailer: recordingMailer() });
    await send(g, { networks: ["facebook"], texts: { facebook: "Tonight!" } }, { publisher, mailer: recordingMailer() });
    expect(publisher.sent.map((p) => p.text)).toEqual(["Tickets on sale Friday", "Tonight!"]);
    expect(await socialLogFor(db, g.actor, g.artist.id)).toHaveLength(2);
  });

  it("waits for an item that goes live later, posting when it does", async () => {
    const g = await given();
    await db.update(newsPosts).set({ publishedAt: later });
    const result = await send(g, { networks: ["facebook"] });
    expect(result).toMatchObject({ scheduled: true, sendAt: later });
  });

  it("can be changed or cancelled before it goes, and not after", async () => {
    const g = await given();
    const deps = { publisher: fakePublisher(), mailer: recordingMailer() };
    const { postId } = await send(g, { sendAt: later }, deps);
    const evenLater = new Date("2026-12-15T18:00:00Z");
    await changeScheduledSocialPost(db, g.actor, g.artist.id, postId, { sendAt: evenLater, texts: { facebook: "Out now", instagram: `Out now\n\n${LINK_IN_BIO}` } }, { now });
    const changed = await scheduledSocialPost(db, g.actor, g.artist.id, postId);
    expect(changed.sendAt).toEqual(evenLater);
    expect(changed.targets.map((t) => t.text)).toEqual(["Out now", `Out now\n\n${LINK_IN_BIO}`]);
    await expect(changeScheduledSocialPost(db, g.actor, g.artist.id, postId, { sendAt: new Date("2026-12-01T00:00:00Z"), texts: {} }, { now })).rejects.toMatchObject({ code: "social-send-at-past" });

    await cancelScheduledSocialPost(db, g.actor, g.artist.id, postId, { now });
    expect((await socialLogFor(db, g.actor, g.artist.id))[0].targets.map((t) => t.status)).toEqual(["cancelled", "cancelled"]);
    expect(await sendDueSocialPosts(db, adminOrigin, deps, { now: evenLater })).toMatchObject({ posts: 0 });
    await expect(cancelScheduledSocialPost(db, g.actor, g.artist.id, postId, { now })).rejects.toMatchObject({ code: "social-post-gone" });
  });

  it("waits longer when its item's go-live time moves later", async () => {
    const g = await given();
    const deps = { publisher: fakePublisher(), mailer: recordingMailer() };
    await db.update(newsPosts).set({ publishedAt: later });
    await send(g, { networks: ["facebook"] }, deps);
    const evenLater = new Date("2026-12-16T09:00:00Z");
    await db.update(newsPosts).set({ publishedAt: evenLater });
    await sendDueSocialPosts(db, adminOrigin, deps, { now: later });
    expect(deps.publisher.sent).toEqual([]);
    await sendDueSocialPosts(db, adminOrigin, deps, { now: evenLater });
    expect(deps.publisher.sent).toHaveLength(1);
  });

  it("is cancelled when the item is unpublished before it goes", async () => {
    const g = await given();
    const deps = { publisher: fakePublisher(), mailer: recordingMailer() };
    await send(g, { networks: ["facebook"], sendAt: later }, deps);
    await db.update(newsPosts).set({ publishedAt: null });
    await sendDueSocialPosts(db, adminOrigin, deps, { now: later });
    expect(deps.publisher.sent).toEqual([]);
    expect((await socialLogFor(db, g.actor, g.artist.id))[0].targets[0]).toMatchObject({ status: "cancelled" });
  });

  it("is cancelled when the Main Site moves to Standard, after the warning lists it", async () => {
    const g = await given();
    const deps = { publisher: fakePublisher(), mailer: recordingMailer() };
    await send(g, { networks: ["facebook"], sendAt: later }, deps);
    expect(await whatStopsOnStandard(db, g.site.id)).toContainEqual({ feature: "Social posting", stops: ["Scheduled Social post: New album announced, 14 December 2026 at 09:00 (UK time)"] });
    await setSitePlan(db, g.workspace.id, g.site.id, "standard", null);
    expect((await socialLogFor(db, g.actor, g.artist.id))[0].targets[0]).toMatchObject({ status: "cancelled" });
    expect(await whatStopsOnStandard(db, g.site.id)).toEqual([]);
  });
});
