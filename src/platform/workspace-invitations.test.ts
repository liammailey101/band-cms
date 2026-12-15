import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist } from "../../tests/fixtures";
import { findSignedInStaff, redeemSignInLink } from "../admin/sign-in";
import { paymentDue } from "../billing/payment-due";
import { billingAccounts, sites, staff, workspaces } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import { listPlatformLog } from "./platform-log";
import { addPlatformStaff } from "./platform-staff";
import { adminOriginBeside, cancelOwnerInvitation, createWorkspaceAndInvite, inviteWorkspaceOwner, pendingOwnerInvitations, resendOwnerInvitation } from "./workspace-invitations";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });
const adminOrigin = "https://admin.bandcms.test";
const now = new Date("2026-12-15T12:00:00Z");

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

async function givenOwner() {
  return addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
}

const input = { name: "Midnight Mango", slug: "midnight-mango", ownerEmail: "Boss@MidnightMango.test", ownerName: "Boss", adminOrigin, now };

describe("creating a Workspace and inviting its owner", () => {
  it("creates the Workspace, emails its owner a link that signs them in there, and logs it", async () => {
    const actor = await givenOwner();
    const { mailer, sent } = recordingMailer();
    const workspace = await createWorkspaceAndInvite(db, mailer, actor, input);
    expect(sent).toEqual([{ kind: "invitation", to: "boss@midnightmango.test", workspaceName: "Midnight Mango", invitedByName: "Band CMS", link: expect.stringMatching(/^https:\/\/admin\.bandcms\.test\/midnight-mango\/sign-in\/verify\?token=/) }]);

    const token = new URL(sent[0].link).searchParams.get("token")!;
    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now });
    const signedIn = await findSignedInStaff(db, { workspaceSlug: "midnight-mango", sessionToken: session!.sessionToken, now });
    expect(signedIn?.staff).toMatchObject({ email: "boss@midnightmango.test", isOwner: true });

    const [entry] = (await listPlatformLog(db, { workspaceId: workspace.id })).items;
    expect(entry).toMatchObject({ kind: "workspace.created", actorName: "LL", ownerSummary: "Band CMS created this Workspace and invited boss@midnightmango.test as its owner" });
  });

  it("refuses a bad, reserved or taken address, and leaves nothing behind when the email fails", async () => {
    const actor = await givenOwner();
    const { mailer } = recordingMailer();
    await expect(createWorkspaceAndInvite(db, mailer, actor, { ...input, slug: "Not ok!" })).rejects.toMatchObject({ code: "address-invalid", field: "slug" });
    await expect(createWorkspaceAndInvite(db, mailer, actor, { ...input, slug: "platform" })).rejects.toMatchObject({ code: "address-reserved" });
    await createWorkspaceAndInvite(db, mailer, actor, input);
    await expect(createWorkspaceAndInvite(db, mailer, actor, input)).rejects.toMatchObject({ code: "address-taken" });
    const failing: Mailer = { send: async () => Promise.reject(new Error("mail down")) };
    await expect(createWorkspaceAndInvite(db, failing, actor, { ...input, slug: "other" })).rejects.toThrow("mail down");
    expect(await db.select().from(workspaces).where(eq(workspaces.slug, "other"))).toEqual([]);
  });

  it("is for Platform owners only", async () => {
    const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "S", role: "support" }, TEST_ACTOR);
    await expect(createWorkspaceAndInvite(db, recordingMailer().mailer, support, input)).rejects.toMatchObject({ code: "not-found" });
  });

  it("sends an unused invitation again, cancels it, and invites someone else", async () => {
    const actor = await givenOwner();
    const { mailer, sent } = recordingMailer();
    const workspace = await createWorkspaceAndInvite(db, mailer, actor, input);
    const [pending] = await pendingOwnerInvitations(db, workspace.id);
    await resendOwnerInvitation(db, mailer, actor, { workspaceId: workspace.id, staffId: pending.id, adminOrigin, now });
    expect(sent).toHaveLength(2);

    await cancelOwnerInvitation(db, actor, { workspaceId: workspace.id, staffId: pending.id });
    expect(await pendingOwnerInvitations(db, workspace.id)).toEqual([]);
    // Its links no longer sign anyone in.
    const token = new URL(sent[1].link).searchParams.get("token")!;
    expect(await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now })).toBeNull();

    await inviteWorkspaceOwner(db, mailer, actor, { workspaceId: workspace.id, ownerEmail: "new@midnightmango.test", ownerName: "", adminOrigin, now });
    expect((await pendingOwnerInvitations(db, workspace.id)).map((p) => p.email)).toEqual(["new@midnightmango.test"]);
    expect((await listPlatformLog(db, { workspaceId: workspace.id })).items.map((e) => e.kind)).toEqual(["workspace.owner_invited", "workspace.invitation_cancelled", "workspace.invitation_resent", "workspace.created"]);
  });

  it("never treats an owner Band CMS didn't invite as an invitation", async () => {
    const actor = await givenOwner();
    const workspace = await createWorkspaceAndInvite(db, recordingMailer().mailer, actor, input);
    const [seeded] = await db.insert(staff).values({ workspaceId: workspace.id, email: "seeded@example.com", name: "Seeded", isOwner: true }).returning();
    expect((await pendingOwnerInvitations(db, workspace.id)).map((p) => p.email)).toEqual(["boss@midnightmango.test"]);
    await expect(cancelOwnerInvitation(db, actor, { workspaceId: workspace.id, staffId: seeded.id })).rejects.toMatchObject({ code: "invitation-not-found" });
  });

  it("won't send again or cancel an invitation once it has been used", async () => {
    const actor = await givenOwner();
    const { mailer, sent } = recordingMailer();
    const workspace = await createWorkspaceAndInvite(db, mailer, actor, input);
    const [pending] = await pendingOwnerInvitations(db, workspace.id);
    await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token: new URL(sent[0].link).searchParams.get("token")!, now });
    expect(await pendingOwnerInvitations(db, workspace.id)).toEqual([]);
    await expect(cancelOwnerInvitation(db, actor, { workspaceId: workspace.id, staffId: pending.id })).rejects.toMatchObject({ code: "invitation-not-found" });
    expect(await db.select().from(staff).where(eq(staff.id, pending.id))).toHaveLength(1);
  });

  it("gives the Workspace 30 days to add payment once it has billed Sites", async () => {
    const actor = await givenOwner();
    const workspace = await createWorkspaceAndInvite(db, recordingMailer().mailer, actor, input);
    expect(await paymentDue(db, workspace.id, now)).toBeNull();
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "Band" });
    const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Band", subdomain: "band" }).returning();
    expect(await paymentDue(db, workspace.id, now)).toMatchObject({ daysLeft: 30 });
    expect(await paymentDue(db, workspace.id, new Date(now.getTime() + 29.5 * 24 * 60 * 60 * 1000))).toMatchObject({ daysLeft: 1 });
    // A free Site has nothing to pay.
    await db.update(sites).set({ freeUntil: new Date("2027-12-01T00:00:00Z") }).where(eq(sites.id, site.id));
    expect(await paymentDue(db, workspace.id, now)).toBeNull();
    await db.update(sites).set({ freeUntil: null }).where(eq(sites.id, site.id));
    // A Checkout never finished leaves no paying subscription.
    await db.insert(billingAccounts).values({ workspaceId: workspace.id, stripeSubscriptionId: "sub_1", status: "incomplete_expired" });
    expect(await paymentDue(db, workspace.id, now)).toMatchObject({ daysLeft: 30 });
    await db.update(billingAccounts).set({ status: "active" }).where(eq(billingAccounts.workspaceId, workspace.id));
    expect(await paymentDue(db, workspace.id, now)).toBeNull();
  });

  it("puts the Workspaces' admin beside the Platform admin", () => {
    expect(adminOriginBeside("https://platform.bandcms.com")).toBe("https://admin.bandcms.com");
    expect(adminOriginBeside("http://platform.bandcms.localhost:3000")).toBe("http://admin.bandcms.localhost:3000");
  });
});
