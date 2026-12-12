import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPhoto } from "../../tests/fixtures";
import { setContributorSettings } from "../admin/artists";
import { listVisibleArtists, mayOnArtist } from "../admin/permissions";
import { setStaffRoles } from "../admin/staff";
import { approvalOf, approvalQueue, approve, sendBack, submitForApproval } from "./approvals";
import { editableArtistProfile } from "./artist-profile";
import { createGig, deleteGig, discardGigDraft, editableGig, publishGig, saveGigDraft, unpublishGig, type GigDraftInput } from "./gigs";
import { liveGig } from "./gigs-public";
import { deleteMedia, updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import { createNewsPost, deleteNewsPost, publishNewsPost, saveNewsDraft } from "./news";

const db = useTestDb({ beforeEach, afterAll });

const gigForm = (input: Partial<GigDraftInput> = {}): GigDraftInput => ({
  slug: "",
  date: "2027-03-14",
  time: "19:30",
  venue: "Ulster Hall",
  city: "Belfast",
  country: "UK",
  ticketUrl: "https://tickets.example.com",
  status: "on-sale",
  supportActs: "",
  setList: "",
  galleryUrl: "",
  ...input,
});

async function givenTeam(options: { enabled?: boolean; approval?: boolean } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const band = await givenStaff(db, { workspaceId: workspace.id, email: "damian@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const ash = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: options.approval ?? true });
  await setStaffRoles(db, workspace.id, band.id, { [artist.id]: "contributor" });
  if (options.enabled === false) await setContributorSettings(db, workspace.id, artist.id, { enabled: false, approval: options.approval ?? true });
  return { workspace, owner, editor, designer, band, artist, ash };
}

describe("Artist contributors", () => {
  it("are off by default: the role cannot be given until an owner turns them on", async () => {
    const workspace = await givenWorkspace(db);
    const band = await givenStaff(db, { workspaceId: workspace.id, email: "band@x.test" });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });

    await expect(setStaffRoles(db, workspace.id, band.id, { [artist.id]: "contributor" })).rejects.toMatchObject({ code: "contributors-off" });

    await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: true });
    await setStaffRoles(db, workspace.id, band.id, { [artist.id]: "contributor" });
    expect(await mayOnArtist(db, band, artist.id, "edit-content")).toBe(true);
  });

  it("lose the Artist while contributors are turned off, and get it back when turned on, keeping their role", async () => {
    const { workspace, band, artist } = await givenTeam({ enabled: false });

    expect(await mayOnArtist(db, band, artist.id, "edit-content")).toBe(false);
    expect(await listVisibleArtists(db, band)).toEqual([]);
    // Saving the person's other roles keeps a contributor role already held.
    await setStaffRoles(db, workspace.id, band.id, { [artist.id]: "contributor" });

    await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: true });
    expect(await listVisibleArtists(db, band)).toEqual([{ id: artist.id, name: "The Undertones", access: { role: "contributor", approval: true } }]);
  });

  it("edit Content only, for that Artist only", async () => {
    const { band, artist, ash } = await givenTeam();

    expect(await mayOnArtist(db, band, artist.id, "edit-content")).toBe(true);
    expect(await mayOnArtist(db, band, artist.id, "use-media")).toBe(true);
    expect(await mayOnArtist(db, band, artist.id, "edit-design")).toBe(false);
    expect(await mayOnArtist(db, band, artist.id, "approve-content")).toBe(false);
    expect(await mayOnArtist(db, band, ash.id, "edit-content")).toBe(false);
  });

  it("cannot publish, unpublish or delete live Content while their changes need Approval", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());

    await expect(publishGig(db, band, artist.id, gig.id)).rejects.toMatchObject({ code: "not-permitted" });
    await publishGig(db, editor, artist.id, gig.id);
    await expect(unpublishGig(db, band, artist.id, gig.id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(deleteGig(db, band, artist.id, gig.id)).rejects.toMatchObject({ code: "not-permitted" });
    // Changing a live Gig only makes a Draft: visitors still see the old one.
    await saveGigDraft(db, band, artist.id, gig.id, gigForm({ venue: "Limelight" }));
    expect((await liveGig(db, artist.id, "2027-03-14-ulster-hall"))?.venue).toBe("Ulster Hall");
  });

  it("may delete a Draft of their own that was never published", async () => {
    const { band, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());

    await deleteGig(db, band, artist.id, gig.id);
    await expect(editableGig(db, band, artist.id, gig.id)).rejects.toMatchObject({ code: "gig-not-found" });
  });

  it("may change or delete only their own media that no live Site shows, while their changes need Approval", async () => {
    const { band, editor, artist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-approvals-")));
    const bytes = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#884422" } }).jpeg().toBuffer();
    const file = (name: string) => new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
    const details = { title: "Renamed", altText: "The band on stage", decorative: false };
    const theirs = await uploadMedia(db, band, artist.id, file("theirs.jpg"), { storage, tags: { names: ["live"], createSimilar: true } });
    const editors = await uploadMedia(db, editor, artist.id, file("editors.jpg"), { storage });

    await updateMedia(db, band, artist.id, theirs.id, details);
    await expect(updateMedia(db, band, artist.id, editors.id, details)).rejects.toMatchObject({ code: "media-live-needs-staff" });
    await expect(deleteMedia(db, band, artist.id, editors.id, { storage })).rejects.toMatchObject({ code: "media-live-needs-staff" });

    // Once a live News post shows it, it is no longer theirs to change.
    const post = await createNewsPost(db, editor, artist.id, { title: "Cover" });
    await saveNewsDraft(db, editor, artist.id, post.id, { title: "Cover", slug: "", summary: "", body: "Loud.", coverImage: theirs.id, tags: "", author: "" });
    await publishNewsPost(db, editor, artist.id, post.id);
    await expect(updateMedia(db, band, artist.id, theirs.id, details)).rejects.toMatchObject({ code: "media-live-needs-staff" });
    await expect(deleteMedia(db, band, artist.id, theirs.id, { storage })).rejects.toMatchObject({ code: "media-live-needs-staff" });
  });

  it("cannot open the profile, Line-up or press quotes while their changes need Approval: those go live on save", async () => {
    const { band, artist } = await givenTeam();

    await expect(editableArtistProfile(db, band, artist.id)).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("publish directly, profile included, when the Artist needs no Approval", async () => {
    const { band, artist } = await givenTeam({ approval: false });
    const gig = await createGig(db, band, artist.id, gigForm());

    await publishGig(db, band, artist.id, gig.id);
    expect((await liveGig(db, artist.id, "2027-03-14-ulster-hall"))?.venue).toBe("Ulster Hall");
    await expect(editableArtistProfile(db, band, artist.id)).resolves.toMatchObject({ id: artist.id });
  });
});

describe("Approval", () => {
  it("puts a contributor's Draft live only once Staff approve it", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());

    await submitForApproval(db, band, artist.id, "gig", gig.id);
    expect(await liveGig(db, artist.id, "2027-03-14-ulster-hall")).toBeNull();
    expect(await approvalOf(db, "gig", gig.id)).toMatchObject({ status: "pending", note: "" });

    const [queued] = (await approvalQueue(db, editor)).items;
    expect(queued).toMatchObject({ artistName: "The Undertones", contentType: "gig", itemId: gig.id, name: "Ulster Hall, Belfast", live: false, submitterEmail: "damian@x.test" });

    await approve(db, editor, queued.id);
    expect((await liveGig(db, artist.id, "2027-03-14-ulster-hall"))?.venue).toBe("Ulster Hall");
    expect(await approvalOf(db, "gig", gig.id)).toBeNull();
    expect((await approvalQueue(db, editor)).items).toEqual([]);
  });

  it("approves changes to a live item, naming them from the Draft", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, gigForm());
    await publishGig(db, editor, artist.id, gig.id);

    await saveGigDraft(db, band, artist.id, gig.id, gigForm({ venue: "Limelight", slug: "2027-03-14-ulster-hall" }));
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    const [queued] = (await approvalQueue(db, editor)).items;
    expect(queued).toMatchObject({ name: "Limelight, Belfast", live: true });

    await approve(db, editor, queued.id);
    expect((await liveGig(db, artist.id, "2027-03-14-ulster-hall"))?.venue).toBe("Limelight");
  });

  it("withdraws a waiting Approval when the Draft changes again, so Staff only ever approve what was submitted", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    const [queued] = (await approvalQueue(db, editor)).items;

    await saveGigDraft(db, band, artist.id, gig.id, gigForm({ venue: "Somewhere unseen" }));
    expect(await approvalOf(db, "gig", gig.id)).toBeNull();
    await expect(approve(db, editor, queued.id)).rejects.toMatchObject({ code: "approval-not-found" });
    expect(await liveGig(db, artist.id, "2027-03-14-ulster-hall")).toBeNull();
  });

  it("queue by type, oldest first unless asked for newest", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    const post = await createNewsPost(db, band, artist.id, { title: "New single" });
    await submitForApproval(db, band, artist.id, "news", post.id);
    const types = async (filter: Record<string, string>) => (await approvalQueue(db, editor, { filter })).items.map((item) => item.contentType);

    expect(await types({})).toEqual(["gig", "news"]);
    expect(await types({ sort: "newest" })).toEqual(["news", "gig"]);
    expect(await types({ type: "news" })).toEqual(["news"]);
  });

  it("keeps Staff's note while a sent-back Draft is reworked", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    await sendBack(db, editor, (await approvalQueue(db, editor)).items[0].id, "Wrong city.");

    await saveGigDraft(db, band, artist.id, gig.id, gigForm({ city: "Derry" }));
    expect(await approvalOf(db, "gig", gig.id)).toMatchObject({ status: "sent-back", note: "Wrong city." });
  });

  it("is over when the changes to a live item are discarded", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, gigForm());
    await publishGig(db, editor, artist.id, gig.id);
    await saveGigDraft(db, band, artist.id, gig.id, gigForm({ venue: "Limelight", slug: "2027-03-14-ulster-hall" }));
    await submitForApproval(db, band, artist.id, "gig", gig.id);

    await discardGigDraft(db, band, artist.id, gig.id);
    expect((await approvalQueue(db, editor)).items).toEqual([]);
  });

  it("refuses to submit a live item with no changes", async () => {
    const { band, editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, gigForm());
    await publishGig(db, editor, artist.id, gig.id);

    await expect(submitForApproval(db, band, artist.id, "gig", gig.id)).rejects.toMatchObject({ code: "nothing-to-approve" });
  });

  it("sends a Draft back with a note, and it waits again once resubmitted", async () => {
    const { band, owner, artist } = await givenTeam();
    const post = await createNewsPost(db, band, artist.id, { title: "New single" });
    await submitForApproval(db, band, artist.id, "news", post.id);
    const [queued] = (await approvalQueue(db, owner)).items;
    expect(queued.name).toBe("New single");

    await expect(sendBack(db, owner, queued.id, "   ")).rejects.toMatchObject({ code: "note-missing", field: "note" });
    await sendBack(db, owner, queued.id, "Add the release date, please.");
    expect(await approvalOf(db, "news", post.id)).toMatchObject({ status: "sent-back", note: "Add the release date, please." });
    expect((await approvalQueue(db, owner)).items).toEqual([]);
    await expect(approve(db, owner, queued.id)).rejects.toMatchObject({ code: "approval-not-found" });

    await submitForApproval(db, band, artist.id, "news", post.id);
    expect(await approvalOf(db, "news", post.id)).toMatchObject({ status: "pending", note: "" });
    expect((await approvalQueue(db, owner)).items).toHaveLength(1);
  });

  it("is over once an Editor publishes or deletes the item themselves", async () => {
    const { band, editor, artist } = await givenTeam();
    const post = await createNewsPost(db, band, artist.id, { title: "One" });
    const cover = await givenPhoto(db, artist.id);
    await saveNewsDraft(db, band, artist.id, post.id, { title: "One", slug: "", summary: "", body: "Loud.", coverImage: cover.id, tags: "", author: "" });
    const other = await createNewsPost(db, band, artist.id, { title: "Two" });
    await submitForApproval(db, band, artist.id, "news", post.id);
    await submitForApproval(db, band, artist.id, "news", other.id);

    await publishNewsPost(db, editor, artist.id, post.id);
    await deleteNewsPost(db, editor, artist.id, other.id);
    expect((await approvalQueue(db, editor)).items).toEqual([]);
  });

  it("is only for Staff who may approve: contributors and Designers see an empty queue and cannot act", async () => {
    const { band, designer, editor, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    const [queued] = (await approvalQueue(db, editor)).items;

    expect((await approvalQueue(db, band)).items).toEqual([]);
    expect((await approvalQueue(db, designer)).items).toEqual([]);
    await expect(approve(db, band, queued.id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(approve(db, designer, queued.id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(sendBack(db, band, queued.id, "No")).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("never reaches another Workspace's Approvals", async () => {
    const { band, owner, artist } = await givenTeam();
    const gig = await createGig(db, band, artist.id, gigForm());
    await submitForApproval(db, band, artist.id, "gig", gig.id);
    const other = await givenWorkspace(db, { slug: "other-mgmt" });
    const otherOwner = await givenStaff(db, { workspaceId: other.id, email: "owner@y.test", isOwner: true });
    const [queued] = (await approvalQueue(db, owner)).items;

    expect((await approvalQueue(db, otherOwner)).items).toEqual([]);
    await expect(approve(db, otherOwner, queued.id)).rejects.toMatchObject({ code: "approval-not-found" });
  });

  it("is not needed for Editors: they publish directly", async () => {
    const { editor, artist } = await givenTeam();
    const gig = await createGig(db, editor, artist.id, gigForm());

    await publishGig(db, editor, artist.id, gig.id);
    expect(await liveGig(db, artist.id, "2027-03-14-ulster-hall")).not.toBeNull();
    expect((await approvalQueue(db, editor)).items).toEqual([]);
  });
});
