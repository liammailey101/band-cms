import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenWorkspace } from "../../tests/fixtures";
import { workspaces } from "../db/schema";
import { giveFreeBuildsAs } from "./free-builds";
import { listOwnerPlatformLog } from "./platform-log";
import { addPlatformStaff } from "./platform-staff";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });

describe("free AI builds from the Platform admin", () => {
  it("gives a Workspace free builds, adding to what it has, and tells its owners why", async () => {
    const owner = await addPlatformStaff(
      db,
      { email: "ll@bandcms.test", name: "LL", role: "owner" },
      TEST_ACTOR,
    );
    const workspace = await givenWorkspace(db, {
      name: "Midnight Mango",
      slug: "midnight-mango",
    });
    expect(
      await giveFreeBuildsAs(db, owner, {
        workspaceId: workspace.id,
        count: "2",
        reason: "Pilot terms",
      }),
    ).toBe(2);
    expect(
      await giveFreeBuildsAs(db, owner, {
        workspaceId: workspace.id,
        count: " 1 ",
        reason: "Sorry for the outage",
      }),
    ).toBe(3);
    expect(
      (
        await db
          .select()
          .from(workspaces)
          .where(eq(workspaces.id, workspace.id))
      )[0].freeCreatorsLeft,
    ).toBe(3);
    expect(
      (await listOwnerPlatformLog(db, workspace.id)).items.map((e) => [
        e.ownerSummary,
        e.reason,
      ]),
    ).toEqual([
      [
        "Band CMS gave you 1 free build of the AI site creator, to use on Sites of your choosing (3 left)",
        "Sorry for the outage",
      ],
      [
        "Band CMS gave you 2 free builds of the AI site creator, to use on Sites of your choosing (2 left)",
        "Pilot terms",
      ],
    ]);
  });

  it("needs a number from 1 to 20, a reason, a Workspace and a Platform owner", async () => {
    const owner = await addPlatformStaff(
      db,
      { email: "ll@bandcms.test", name: "LL", role: "owner" },
      TEST_ACTOR,
    );
    const workspace = await givenWorkspace(db);
    const at = { workspaceId: workspace.id, reason: "Pilot" };
    for (const count of ["0", "21", "1.5", "-1", "", "two"])
      await expect(
        giveFreeBuildsAs(db, owner, { ...at, count }),
      ).rejects.toMatchObject({ code: "free-builds-invalid", field: "count" });
    await expect(
      giveFreeBuildsAs(db, owner, { ...at, count: "1", reason: " " }),
    ).rejects.toMatchObject({ code: "reason-missing" });
    await expect(
      giveFreeBuildsAs(db, owner, {
        ...at,
        count: "1",
        workspaceId: "00000000-0000-4000-8000-000000000000",
      }),
    ).rejects.toMatchObject({ code: "workspace-not-found" });
    const support = await addPlatformStaff(
      db,
      { email: "s@bandcms.test", name: "S", role: "support" },
      TEST_ACTOR,
    );
    await expect(
      giveFreeBuildsAs(db, support, { ...at, count: "1" }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(
      (
        await db
          .select()
          .from(workspaces)
          .where(eq(workspaces.id, workspace.id))
      )[0].freeCreatorsLeft,
    ).toBe(0);
  });
});
