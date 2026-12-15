import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite, setContributorSettings } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setStaffRoles } from "../admin/staff";
import { setSitePlan } from "../billing/plan";
import { approvalQueue, approve, sendBack, submitForApproval } from "../content/approvals";
import { createNewsPost, saveNewsDraft } from "../content/news";
import { socialAccounts } from "../db/schema";
import type { Email } from "../email/mailer";
import { encryptSecret } from "../security/secrets";
import { socialLogFor } from "./posts";
import type { PublishInput, SocialPublisher } from "./publisher";
import { dropSocialPostRequest, requestSocialPost, sendRequestedSocialPost, socialRequestOfApproval, socialRequestPanelFor, socialRequestsFor } from "./requests";

const db = useTestDb({ beforeEach, afterAll });
const adminOrigin = "http://admin.bandcms.localhost:3000";

function fakePublisher(): SocialPublisher & { sent: PublishInput[] } {
  const sent: PublishInput[] = [];
  return { sent, async publish(input) { sent.push(input); return { url: `https://${input.network}.test/p/${sent.length}` }; } };
}
const mailer = () => ({ sent: [] as Email[], async send(email: Email) { this.sent.push(email); } });

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", isOwner: true });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@mm.test" });
  const band = await givenStaff(db, { workspaceId: workspace.id, email: "band@mm.test", name: "Damian" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  await setSitePlan(db, workspace.id, site.id, "plus", null);
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: true });
  await setStaffRoles(db, workspace.id, band.id, { [artist.id]: "contributor" });
  await db.insert(socialAccounts).values({ artistId: artist.id, network: "facebook", externalId: "page-1", name: "The Undertones", accessTokenEncrypted: encryptSecret("page-token") });
  const photo = await givenPhoto(db, artist.id);
  const post = await createNewsPost(db, band, artist.id, { title: "New album" });
  await saveNewsDraft(db, band, artist.id, post.id, { title: "New album", slug: "new-album", summary: "Out in March.", body: "Loud.", coverImage: photo.id, tags: "", author: "" });
  const as = (s: { id: string }) => ({ id: s.id, workspaceId: workspace.id, isOwner: s.id === owner.id });
  return { workspace, artist, site, post, owner: as(owner), editor: as(editor), band: as(band) };
}

async function submitWithPost(g: Awaited<ReturnType<typeof given>>, sendAt: Date | null = null) {
  await submitForApproval(db, g.band, g.artist.id, "news", g.post.id);
  await requestSocialPost(db, g.band, g.artist.id, "news", g.post.id, { networks: ["facebook", "tiktok"], texts: { facebook: "Big news" }, siteId: null, sendAt });
  return (await approvalQueue(db, g.editor)).items.find((item) => item.itemId === g.post.id)!;
}

/** Approve, as the route does: the Social post is read first, then sent. */
async function approveWithPost(g: Awaited<ReturnType<typeof given>>, approvalId: string, publisher = fakePublisher()) {
  const request = await socialRequestOfApproval(db, approvalId);
  await approve(db, g.editor, approvalId);
  return request && sendRequestedSocialPost(db, g.editor, request, adminOrigin, { publisher, mailer: mailer() });
}

describe("a contributor's Social post", () => {
  it("is offered to a contributor whose Drafts need Approval, with what they asked for before", async () => {
    const g = await given();
    expect((await socialRequestPanelFor(db, g.band, g.artist.id, "news", g.post.id, { hasImage: true }))?.request).toBeNull();
    await submitWithPost(g);
    const again = await socialRequestPanelFor(db, g.band, g.artist.id, "news", g.post.id, { hasImage: true });
    expect(again?.request).toMatchObject({ networks: ["facebook"], texts: { facebook: "Big news" } });
    expect(again?.panel.accounts[0].ticked).toBe(true);
    expect(await socialRequestPanelFor(db, g.editor, g.artist.id, "news", g.post.id)).toBeNull();
  });

  it("waits with the item in the Approval queue, keeping only connected networks, and goes when the item is approved", async () => {
    const g = await given();
    const queued = await submitWithPost(g);
    expect((await socialRequestsFor(db, [queued.id])).get(queued.id)).toMatchObject({ networks: ["facebook"], sendAt: null });
    const publisher = fakePublisher();
    const result = await approveWithPost(g, queued.id, publisher);
    expect(result).toMatchObject({ sent: { scheduled: false, sent: ["facebook"] } });
    expect(publisher.sent[0].text).toBe("Big news");
    expect((await socialLogFor(db, g.editor, g.artist.id))[0]).toMatchObject({ itemTitle: "New album" });
    expect(await socialRequestOfApproval(db, queued.id)).toBeNull();
  });

  it("is scheduled when its time is still to come at Approval, and goes now when that time has passed", async () => {
    const g = await given();
    const future = new Date(Date.now() + 86_400_000);
    expect(await approveWithPost(g, (await submitWithPost(g, future)).id)).toMatchObject({ sent: { scheduled: true } });

    const h = await given2(g);
    expect(await approveWithPost(h, (await submitWithPost(h, new Date(Date.now() - 86_400_000))).id)).toMatchObject({ sent: { scheduled: false, sent: ["facebook"] } });
  });

  it("is refused, not lost, when social posting stopped before Approval", async () => {
    const g = await given();
    const queued = await submitWithPost(g);
    await setSitePlan(db, g.workspace.id, g.site.id, "standard", null);
    expect(await approveWithPost(g, queued.id)).toMatchObject({ refused: { code: "social-needs-plus" } });
  });

  it("is dropped when the Draft is sent back, published another way, or changed", async () => {
    const g = await given();
    const queued = await submitWithPost(g);
    await sendBack(db, g.editor, queued.id, "Needs a better photo");
    await dropSocialPostRequest(db, queued.id);
    expect((await socialRequestsFor(db, [queued.id])).size).toBe(0);

    const again = await submitWithPost(g);
    await saveNewsDraft(db, g.band, g.artist.id, g.post.id, { title: "New album!", slug: "new-album", summary: "Out in March.", body: "Loud.", coverImage: "", tags: "", author: "" });
    expect(await socialRequestOfApproval(db, again.id)).toBeNull();
  });

  it("is dropped when resubmitted with nothing ticked, and refused for another Artist's Site", async () => {
    const g = await given();
    const queued = await submitWithPost(g);
    await requestSocialPost(db, g.band, g.artist.id, "news", g.post.id, { networks: [], texts: {}, siteId: null, sendAt: null });
    expect((await socialRequestsFor(db, [queued.id])).size).toBe(0);
    await expect(requestSocialPost(db, g.band, g.artist.id, "news", g.post.id, { networks: ["facebook"], texts: {}, siteId: "not-a-site", sendAt: null })).rejects.toMatchObject({ code: "site-not-found" });
  });
});

/** Another News post by the same contributor, for a second Approval. */
async function given2(g: Awaited<ReturnType<typeof given>>) {
  const photo = await givenPhoto(db, g.artist.id);
  const post = await createNewsPost(db, g.band, g.artist.id, { title: "Tour" });
  await saveNewsDraft(db, g.band, g.artist.id, post.id, { title: "Tour", slug: "tour", summary: "Dates.", body: "Loud.", coverImage: photo.id, tags: "", author: "" });
  return { ...g, post };
}
