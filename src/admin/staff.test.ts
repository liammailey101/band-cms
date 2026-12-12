import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import type { Email, Mailer } from "../email/mailer";
import { findSignedInStaff, redeemSignInLink } from "./sign-in";
import {
  INVITATION_LINK_LIFETIME_MS,
  inviteStaff,
  listStaff,
  removeStaff,
  roleChangesFromForm,
  setStaffRoles,
} from "./staff";
import { WorkspaceError } from "./workspace-error";

const db = useTestDb({ beforeEach, afterAll });
const adminOrigin = "https://admin.bandcms.test";

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

async function givenWorkspaceWithOwner(slug = "midnight-mango") {
  const workspace = await givenWorkspace(db, { slug, name: `${slug} Management` });
  const owner = await givenStaff(db, {
    workspaceId: workspace.id,
    email: `owner@${slug}.test`,
    name: "Olive Owner",
    isOwner: true,
  });
  const undertones = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const ash = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  return { workspace, owner, undertones, ash };
}

describe("inviting Staff", () => {
  it("creates a Staff account in this Workspace with its roles and emails an invitation link", async () => {
    const { workspace, owner, undertones } = await givenWorkspaceWithOwner();
    const { mailer, sent } = recordingMailer();

    await inviteStaff(db, mailer, {
      workspace,
      invitedBy: owner,
      email: " Dee@Example.com ",
      name: "Dee Designer",
      roles: { [undertones.id]: "designer" },
      adminOrigin,
    });

    const listed = (await listStaff(db, workspace.id)).items;
    const dee = listed.find((s) => s.email === "dee@example.com");
    expect(dee).toMatchObject({ name: "Dee Designer", isOwner: false });
    expect(dee?.roles).toEqual([{ artistId: undertones.id, artistName: "The Undertones", role: "designer" }]);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "invitation",
      to: "dee@example.com",
      workspaceName: "midnight-mango Management",
      invitedByName: "Olive Owner",
    });
    expect(sent[0].link).toMatch(/^https:\/\/admin\.bandcms\.test\/midnight-mango\/sign-in\/verify\?token=/);
  });

  it("lets the invited person sign in with the link, into this Workspace only", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    await givenWorkspaceWithOwner("other-mgmt");
    const { mailer, sent } = recordingMailer();
    await inviteStaff(db, mailer, {
      workspace,
      invitedBy: owner,
      email: "dee@example.com",
      name: "Dee",
      roles: {},
      adminOrigin,
    });
    const token = new URL(sent[0].link).searchParams.get("token")!;

    expect(await redeemSignInLink(db, { workspaceSlug: "other-mgmt", token })).toBeNull();
    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token });

    const signedIn = await findSignedInStaff(db, {
      workspaceSlug: "midnight-mango",
      sessionToken: session!.sessionToken,
    });
    expect(signedIn?.staff.email).toBe("dee@example.com");
  });

  it("keeps the invitation link working for a week, not 15 minutes", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const { mailer, sent } = recordingMailer();
    const now = new Date("2027-01-01T12:00:00Z");
    await inviteStaff(db, mailer, {
      workspace,
      invitedBy: owner,
      email: "dee@example.com",
      name: "Dee",
      roles: {},
      adminOrigin,
      now,
    });
    const token = new URL(sent[0].link).searchParams.get("token")!;

    const sixDaysLater = new Date(now.getTime() + INVITATION_LINK_LIFETIME_MS - 60_000);
    expect(
      await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now: sixDaysLater }),
    ).not.toBeNull();
  });

  it("leaves no account behind when the invitation cannot be sent, so it can be tried again", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const failing: Mailer = { send: async () => Promise.reject(new Error("mail down")) };
    const input = { workspace, invitedBy: owner, email: "dee@example.com", name: "Dee", roles: {}, adminOrigin };

    await expect(inviteStaff(db, failing, input)).rejects.toThrow("mail down");
    expect((await listStaff(db, workspace.id)).items.map((s) => s.email)).not.toContain("dee@example.com");

    const { mailer, sent } = recordingMailer();
    await inviteStaff(db, mailer, input);
    expect(sent).toHaveLength(1);
  });

  it("refuses someone who already has a Staff account in this Workspace", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const { mailer, sent } = recordingMailer();

    await expect(
      inviteStaff(db, mailer, {
        workspace,
        invitedBy: owner,
        email: "OWNER@midnight-mango.test",
        name: "Again",
        roles: {},
        adminOrigin,
      }),
    ).rejects.toMatchObject({ code: "already-staff" });
    expect(sent).toHaveLength(0);
  });

  it("allows the same email in another Workspace as a separate account (ADR 0004)", async () => {
    const mine = await givenWorkspaceWithOwner();
    const theirs = await givenWorkspaceWithOwner("other-mgmt");
    const { mailer } = recordingMailer();
    const invite = (w: typeof mine) =>
      inviteStaff(db, mailer, {
        workspace: w.workspace,
        invitedBy: w.owner,
        email: "freelancer@example.com",
        name: "Freelancer",
        roles: {},
        adminOrigin,
      });

    await invite(mine);
    await invite(theirs);

    expect((await listStaff(db, mine.workspace.id)).items.map((s) => s.email)).toContain("freelancer@example.com");
    expect((await listStaff(db, theirs.workspace.id)).items.map((s) => s.email)).toContain("freelancer@example.com");
  });

  it.each(["", "not-an-email", "a@b"])("refuses the address %j", async (email) => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const { mailer } = recordingMailer();

    await expect(
      inviteStaff(db, mailer, { workspace, invitedBy: owner, email, name: "X", roles: {}, adminOrigin }),
    ).rejects.toMatchObject({ code: "email-invalid" });
  });

  it("names both a bad address and a name too long", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const { mailer, sent } = recordingMailer();

    await expect(
      inviteStaff(db, mailer, { workspace, invitedBy: owner, email: "nope", name: "x".repeat(201), roles: {}, adminOrigin }),
    ).rejects.toMatchObject({
      problems: [
        { field: "email", code: "email-invalid" },
        { field: "name", code: "name-too-long" },
      ],
    });
    expect(sent).toEqual([]);
  });

  it("refuses roles on another Workspace's Artist and creates nothing", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const theirs = await givenWorkspaceWithOwner("other-mgmt");
    const { mailer, sent } = recordingMailer();

    await expect(
      inviteStaff(db, mailer, {
        workspace,
        invitedBy: owner,
        email: "dee@example.com",
        name: "Dee",
        roles: { [theirs.undertones.id]: "editor" },
        adminOrigin,
      }),
    ).rejects.toMatchObject({ code: "artist-not-found" });
    expect((await listStaff(db, workspace.id)).items.map((s) => s.email)).not.toContain("dee@example.com");
    expect(sent).toHaveLength(0);
  });
});

describe("changing roles", () => {
  async function givenInvitee() {
    const w = await givenWorkspaceWithOwner();
    const dee = await givenStaff(db, { workspaceId: w.workspace.id, email: "dee@example.com" });
    return { ...w, dee };
  }

  it("sets, changes and removes a role per Artist", async () => {
    const { workspace, dee, undertones, ash } = await givenInvitee();

    await setStaffRoles(db, workspace.id, dee.id, { [undertones.id]: "designer", [ash.id]: "editor" });
    await setStaffRoles(db, workspace.id, dee.id, { [undertones.id]: "editor", [ash.id]: null });

    const [listed] = (await listStaff(db, workspace.id)).items.filter((s) => s.id === dee.id);
    expect(listed.roles).toEqual([{ artistId: undertones.id, artistName: "The Undertones", role: "editor" }]);
  });

  it("leaves Artists not mentioned alone", async () => {
    const { workspace, dee, undertones, ash } = await givenInvitee();
    await setStaffRoles(db, workspace.id, dee.id, { [undertones.id]: "designer" });

    await setStaffRoles(db, workspace.id, dee.id, { [ash.id]: "editor" });

    const [listed] = (await listStaff(db, workspace.id)).items.filter((s) => s.id === dee.id);
    expect(listed.roles.map((r) => r.artistName)).toEqual(["Ash", "The Undertones"]);
  });

  it("refuses an unknown role", async () => {
    const { workspace, dee, undertones } = await givenInvitee();

    await expect(
      setStaffRoles(db, workspace.id, dee.id, { [undertones.id]: "admin" as never }),
    ).rejects.toThrow(WorkspaceError);
  });

  it("does not give roles to a Workspace owner, who can already do everything", async () => {
    const { workspace, owner, undertones } = await givenInvitee();

    await expect(
      setStaffRoles(db, workspace.id, owner.id, { [undertones.id]: "editor" }),
    ).rejects.toMatchObject({ code: "owner-needs-no-roles" });
  });

  it("does not touch another Workspace's Staff", async () => {
    const { workspace, undertones } = await givenInvitee();
    const theirs = await givenWorkspaceWithOwner("other-mgmt");
    const theirStaff = await givenStaff(db, { workspaceId: theirs.workspace.id, email: "x@example.com" });

    await expect(
      setStaffRoles(db, workspace.id, theirStaff.id, { [undertones.id]: "editor" }),
    ).rejects.toMatchObject({ code: "staff-not-found" });
    await expect(removeStaff(db, workspace.id, theirStaff.id)).rejects.toMatchObject({
      code: "staff-not-found",
    });
  });
});

describe("removing Staff", () => {
  it("removes the account and signs it out everywhere", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();
    const { mailer, sent } = recordingMailer();
    await inviteStaff(db, mailer, {
      workspace,
      invitedBy: owner,
      email: "dee@example.com",
      name: "Dee",
      roles: {},
      adminOrigin,
    });
    const token = new URL(sent[0].link).searchParams.get("token")!;
    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token });
    const dee = (await listStaff(db, workspace.id)).items.find((s) => s.email === "dee@example.com")!;

    await removeStaff(db, workspace.id, dee.id);

    expect((await listStaff(db, workspace.id)).items.map((s) => s.email)).toEqual(["owner@midnight-mango.test"]);
    expect(
      await findSignedInStaff(db, { workspaceSlug: "midnight-mango", sessionToken: session!.sessionToken }),
    ).toBeNull();
  });

  it("never removes a Workspace owner", async () => {
    const { workspace, owner } = await givenWorkspaceWithOwner();

    await expect(removeStaff(db, workspace.id, owner.id)).rejects.toMatchObject({ code: "owner-cannot-be-removed" });
  });
});

describe("roleChangesFromForm", () => {
  it("reads one role:<artistId> field per Artist, an empty choice meaning no role", () => {
    const form = new FormData();
    form.set("role:a1", "designer");
    form.set("role:a2", "");
    form.set("role:a3", "editor");
    form.set("name", "ignored");

    expect({ ...roleChangesFromForm(form) }).toEqual({ a1: "designer", a2: null, a3: "editor" });
  });

  it("keeps a field named after an object built-in as an ordinary Artist id, which is then refused", async () => {
    const { workspace } = await givenWorkspaceWithOwner();
    const dee = await givenStaff(db, { workspaceId: workspace.id, email: "dee@example.com" });
    const form = new FormData();
    form.set("role:__proto__", "editor");

    const changes = roleChangesFromForm(form);

    expect(Object.keys(changes)).toEqual(["__proto__"]);
    await expect(setStaffRoles(db, workspace.id, dee.id, changes)).rejects.toMatchObject({
      code: "artist-not-found",
    });
  });
});
