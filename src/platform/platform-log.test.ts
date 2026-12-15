import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenWorkspace } from "../../tests/fixtures";
import { platformLog } from "../db/schema";
import { listOwnerPlatformLog, listPlatformLog, recordPlatformChange } from "./platform-log";
import { addPlatformStaff, addPlatformStaffAs, changePlatformRole, removePlatformStaff } from "./platform-staff";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });

describe("the Platform log", () => {
  it("can't be edited or emptied, or an entry deleted until it is 6 years old", async () => {
    await recordPlatformChange(db, { actor: { script: "test" }, kind: "staff.added", summary: "Recent" });
    await db.insert(platformLog).values({ actorName: "test", kind: "staff.added", summary: "Old", at: new Date(Date.now() - 7 * 365 * 24 * 60 * 60 * 1000) });
    await expect(db.update(platformLog).set({ summary: "Changed" })).rejects.toThrow();
    await expect(db.delete(platformLog).where(eq(platformLog.summary, "Recent"))).rejects.toThrow();
    await expect(db.execute(sql`TRUNCATE platform_log`)).rejects.toThrow();
    await db.delete(platformLog).where(eq(platformLog.summary, "Old"));
    expect((await db.select().from(platformLog)).map((e) => e.summary)).toEqual(["Recent"]);
  });

  it("records who changed Platform staff, and why", async () => {
    const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const added = await addPlatformStaffAs(db, owner, { email: "sam@bandcms.test", name: "Sam", role: "support" });
    await changePlatformRole(db, owner, added.id, "owner");
    await removePlatformStaff(db, owner, added.id);

    const entries = (await listPlatformLog(db, {})).items;
    expect(entries.map((e) => [e.actorName, e.kind, e.summary])).toEqual([
      ["LL", "staff.removed", "Removed Sam (sam@bandcms.test), Platform owner"],
      ["LL", "staff.role_changed", "Made Sam Platform owner (was Platform support)"],
      ["LL", "staff.added", "Added Sam (sam@bandcms.test) as Platform support"],
      ["test set-up", "staff.added", "Added LL (ll@bandcms.test) as Platform owner"],
    ]);
    expect((await listPlatformLog(db, { platformStaffId: owner.id, kind: "staff.added" })).items).toHaveLength(1);
  });

  it("shows a Workspace's owners only their own entries with owner wording", async () => {
    const mango = await givenWorkspace(db, { slug: "mango", name: "Midnight Mango" });
    const other = await givenWorkspace(db, { slug: "other", name: "Other" });
    const actor = { id: crypto.randomUUID(), name: "LL" };
    await recordPlatformChange(db, { actor, kind: "staff.added", summary: "Internal note", workspace: { id: mango.id, name: mango.name } });
    await recordPlatformChange(db, { actor, kind: "staff.added", summary: "Made Site free", reason: "Pilot", workspace: { id: mango.id, name: mango.name, ownerSummary: "Band CMS made Undertones free until 10 Dec 2027" } });
    await recordPlatformChange(db, { actor, kind: "staff.added", summary: "Other's", workspace: { id: other.id, name: other.name, ownerSummary: "Something about Other" } });

    expect((await listOwnerPlatformLog(db, mango.id)).items.map((e) => [e.ownerSummary, e.reason])).toEqual([["Band CMS made Undertones free until 10 Dec 2027", "Pilot"]]);
    expect((await listPlatformLog(db, { workspaceId: mango.id })).items).toHaveLength(2);
    // Entries outlive the Workspace.
    await db.execute(sql`DELETE FROM workspaces WHERE id = ${mango.id}`);
    expect((await listPlatformLog(db, { workspaceId: mango.id })).items.map((e) => e.workspaceName)).toEqual(["Midnight Mango", "Midnight Mango"]);
  });
});
