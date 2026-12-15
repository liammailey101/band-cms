import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenStaff, givenWorkspace } from "../../tests/fixtures";
import { viewAsSessions, workspaces } from "../db/schema";
import type { Email } from "../email/mailer";
import { listOwnerPlatformLog, listPlatformLog } from "./platform-log";
import { addPlatformStaff } from "./platform-staff";
import { giveSupportAccess, supportAccessOf, withdrawSupportAccess } from "./support-access";
import { endViewAs, findViewAs, redeemViewAs, startViewAs } from "./view-as";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ADMIN = "http://admin.bandcms.localhost:3000";

function recordingMailer() {
  const sent: Email[] = [];
  return { sent, mailer: { send: async (email: Email) => void sent.push(email) } };
}

async function given() {
  const workspace = await givenWorkspace(db, { name: "Midnight Mango", slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "boss@example.com", name: "Boss", isOwner: true });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "ed@example.com", name: "Ed" });
  const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
  const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "Sam", role: "support" }, TEST_ACTOR);
  return { workspace, owner: { staff: owner, workspace }, editor: { staff: editor, workspace }, ll, support };
}

/** Start a View as and swap its hand-over link for the cookie's token, as the browser does. */
async function viewAs(actor: Parameters<typeof startViewAs>[1], workspaceId: string, emergencyReason?: string, mailer = recordingMailer().mailer) {
  const link = await startViewAs(db, actor, { workspaceId, ...(emergencyReason !== undefined ? { emergencyReason } : {}) }, { now, mailer, adminOrigin: ADMIN });
  const url = new URL(link);
  expect(url.origin + url.pathname).toBe(`${ADMIN}/midnight-mango/view-as`);
  const redeemed = await redeemViewAs(db, "midnight-mango", url.searchParams.get("token")!, now);
  return { link, token: redeemed!.token };
}

describe("Support access (ADR 0013)", () => {
  it("lasts 7 days from when an owner gives it, is logged for owners, and can be withdrawn", async () => {
    const { workspace, owner, editor } = await given();
    expect(await supportAccessOf(db, workspace.id, now)).toBeNull();
    await expect(giveSupportAccess(db, editor, now)).rejects.toThrow();
    expect(await giveSupportAccess(db, owner, now)).toEqual(new Date(now.getTime() + 7 * DAY));
    expect(await supportAccessOf(db, workspace.id, new Date(now.getTime() + 7 * DAY - 1000))).toMatchObject({ givenByName: "Boss" });
    expect(await supportAccessOf(db, workspace.id, new Date(now.getTime() + 7 * DAY))).toBeNull();
    expect(await withdrawSupportAccess(db, owner)).toBe(true);
    expect(await withdrawSupportAccess(db, owner)).toBe(false);
    expect(await supportAccessOf(db, workspace.id, now)).toBeNull();
    expect((await listOwnerPlatformLog(db, workspace.id)).items.map((e) => e.ownerSummary)).toEqual([
      "Boss withdrew Band CMS's Support access",
      "Boss gave Band CMS Support access until 22 December 2026",
    ]);
  });
});

describe("View as (ADR 0013)", () => {
  it("shows the admin as the first owner, with Support access, for either Platform role, logged for the owners", async () => {
    const { workspace, owner, support } = await given();
    await expect(startViewAs(db, support, { workspaceId: workspace.id }, { now, mailer: recordingMailer().mailer, adminOrigin: ADMIN })).rejects.toMatchObject({ code: "support-access-needed" });
    await giveSupportAccess(db, owner, now);
    const { mailer, sent } = recordingMailer();
    const { token } = await viewAs(support, workspace.id, undefined, mailer);
    expect(sent).toEqual([]);
    const viewing = await findViewAs(db, "midnight-mango", token, now);
    expect(viewing).toMatchObject({ staff: { id: owner.staff.id }, workspace: { id: workspace.id }, viewAs: { by: "Sam", emergency: false } });
    expect((await listOwnerPlatformLog(db, workspace.id)).items[0].ownerSummary).toBe("Sam at Band CMS viewed your admin as an owner, read-only, with your Support access");
    // Another Workspace's admin doesn't take it.
    await givenWorkspace(db, { slug: "other" });
    expect(await findViewAs(db, "other", token, now)).toBeNull();
  });

  it("hands over once, within a minute, and only to its own Workspace", async () => {
    const { workspace, owner, support } = await given();
    await giveSupportAccess(db, owner, now);
    const start = () => startViewAs(db, support, { workspaceId: workspace.id }, { now, mailer: recordingMailer().mailer, adminOrigin: ADMIN }).then((link) => new URL(link).searchParams.get("token")!);
    const used = await start();
    expect(await redeemViewAs(db, "midnight-mango", used, now)).not.toBeNull();
    expect(await redeemViewAs(db, "midnight-mango", used, now)).toBeNull();
    expect(await redeemViewAs(db, "midnight-mango", await start(), new Date(now.getTime() + 61_000))).toBeNull();
    await givenWorkspace(db, { slug: "other" });
    expect(await redeemViewAs(db, "other", await start(), now)).toBeNull();
    expect(await redeemViewAs(db, "midnight-mango", "", now)).toBeNull();
  });

  it("ends after an hour, on exit, when Support access is withdrawn, or when the Workspace closes", async () => {
    const { workspace, owner, support } = await given();
    await giveSupportAccess(db, owner, now);
    const first = await viewAs(support, workspace.id);
    expect(await findViewAs(db, "midnight-mango", first.token, new Date(now.getTime() + 59 * 60_000))).not.toBeNull();
    expect(await findViewAs(db, "midnight-mango", first.token, new Date(now.getTime() + 60 * 60_000))).toBeNull();
    await endViewAs(db, first.token);
    expect(await findViewAs(db, "midnight-mango", first.token, now)).toBeNull();

    const second = await viewAs(support, workspace.id);
    await withdrawSupportAccess(db, owner);
    expect(await findViewAs(db, "midnight-mango", second.token, now)).toBeNull();
    expect(await db.select().from(viewAsSessions)).toEqual([]);

    await giveSupportAccess(db, owner, now);
    const third = await viewAs(support, workspace.id);
    await db.update(workspaces).set({ closedAt: now }).where(eq(workspaces.id, workspace.id));
    expect(await findViewAs(db, "midnight-mango", third.token, now)).toBeNull();
    await expect(startViewAs(db, support, { workspaceId: workspace.id }, { now, mailer: recordingMailer().mailer, adminOrigin: ADMIN })).rejects.toMatchObject({ code: "workspace-closed" });
  });

  it("lets a Platform owner in without Support access only in an emergency, with a reason, emailing the owners", async () => {
    const { workspace, ll, support } = await given();
    await expect(viewAs(support, workspace.id, "Site down")).rejects.toMatchObject({ code: "support-access-needed" });
    await expect(viewAs(ll, workspace.id, " ")).rejects.toMatchObject({ code: "reason-missing" });
    const { mailer, sent } = recordingMailer();
    const { token } = await viewAs(ll, workspace.id, "Their home page is blank for every visitor", mailer);
    expect(await findViewAs(db, "midnight-mango", token, now)).toMatchObject({ viewAs: { by: "LL", emergency: true } });
    expect(sent).toEqual([expect.objectContaining({ kind: "workspace-standing", standing: "viewed-as", to: "boss@example.com", reason: "Their home page is blank for every visitor" })]);
    const [entry] = (await listPlatformLog(db, { workspaceId: workspace.id }, { page: 1, size: 5 })).items;
    expect(entry).toMatchObject({ kind: "workspace.viewed_as", reason: "Their home page is blank for every visitor" });
  });

  it("needs a Workspace with an owner", async () => {
    const { ll } = await given();
    const empty = await givenWorkspace(db, { slug: "empty" });
    await expect(startViewAs(db, ll, { workspaceId: empty.id, emergencyReason: "x" }, { now, mailer: recordingMailer().mailer, adminOrigin: ADMIN })).rejects.toMatchObject({ code: "no-owner" });
    await expect(startViewAs(db, ll, { workspaceId: "nope" }, { now, mailer: recordingMailer().mailer, adminOrigin: ADMIN })).rejects.toMatchObject({ code: "workspace-not-found" });
  });
});
