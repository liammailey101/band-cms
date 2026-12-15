import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { platformPasskeys, platformSessions, platformStaff } from "../db/schema";
import { encryptSecret } from "../security/secrets";
import { hashToken } from "../security/tokens";
import {
  addPlatformStaff,
  addPlatformStaffAs,
  changePlatformRole,
  listPlatformStaff,
  removePlatformStaff,
  resetSecondStep,
} from "./platform-staff";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });

describe("Platform staff", () => {
  it("adds staff with a checked address, name and role", async () => {
    await expect(addPlatformStaff(db, { email: "not an email", name: "X", role: "owner" }, TEST_ACTOR)).rejects.toMatchObject({ code: "email-invalid", field: "email" });
    await expect(addPlatformStaff(db, { email: "a@b.test", name: " ", role: "owner" }, TEST_ACTOR)).rejects.toMatchObject({ code: "name-missing" });
    await expect(addPlatformStaff(db, { email: "a@b.test", name: "A", role: "admin" }, TEST_ACTOR)).rejects.toMatchObject({ code: "role-invalid" });
    await addPlatformStaff(db, { email: "A@B.test", name: "A", role: "owner" }, TEST_ACTOR);
    await expect(addPlatformStaff(db, { email: "a@b.test", name: "A again", role: "support" }, TEST_ACTOR)).rejects.toMatchObject({ code: "email-taken" });
  });

  it("lets only Platform owners add, change or remove staff", async () => {
    const support = await addPlatformStaff(db, { email: "help@bandcms.test", name: "Help", role: "support" }, TEST_ACTOR);
    const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    await expect(addPlatformStaffAs(db, support, { email: "x@bandcms.test", name: "X", role: "owner" })).rejects.toMatchObject({ code: "not-found" });
    await expect(changePlatformRole(db, support, owner.id, "support")).rejects.toMatchObject({ code: "not-found" });
    await expect(removePlatformStaff(db, support, owner.id)).rejects.toMatchObject({ code: "not-found" });

    const added = await addPlatformStaffAs(db, owner, { email: "x@bandcms.test", name: "X", role: "support" });
    await changePlatformRole(db, owner, added.id, "owner");
    expect((await listPlatformStaff(db)).map((s) => [s.email, s.role])).toEqual([
      ["ll@bandcms.test", "owner"],
      ["x@bandcms.test", "owner"],
      ["help@bandcms.test", "support"],
    ]);
    await removePlatformStaff(db, owner, added.id);
    expect((await listPlatformStaff(db)).map((s) => s.email)).toEqual(["ll@bandcms.test", "help@bandcms.test"]);
  });

  it("never lets owners remove themselves or change their own role, so one owner always remains", async () => {
    const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    await expect(removePlatformStaff(db, owner, owner.id)).rejects.toMatchObject({ code: "own-account" });
    await expect(changePlatformRole(db, owner, owner.id, "support")).rejects.toMatchObject({ code: "own-account" });
  });

  it("keeps a Platform owner when two owners demote or remove each other at once", async () => {
    const a = await addPlatformStaff(db, { email: "a@bandcms.test", name: "A", role: "owner" }, TEST_ACTOR);
    const b = await addPlatformStaff(db, { email: "b@bandcms.test", name: "B", role: "owner" }, TEST_ACTOR);
    await Promise.allSettled([changePlatformRole(db, a, b.id, "support"), removePlatformStaff(db, b, a.id)]);
    expect((await listPlatformStaff(db)).filter((s) => s.role === "owner")).toHaveLength(1);
  });

  it("resets someone's second step, ending their sessions", async () => {
    const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const other = await addPlatformStaff(db, { email: "help@bandcms.test", name: "Help", role: "support" }, TEST_ACTOR);
    await db.update(platformStaff).set({ totpSecret: encryptSecret("ABC") });
    await db.insert(platformPasskeys).values({ staffId: other.id, credentialId: "cred", publicKey: "key" });
    await db.insert(platformSessions).values({ staffId: other.id, tokenHash: hashToken("t"), stage: "signed-in", expiresAt: new Date(Date.now() + 60_000) });
    expect((await listPlatformStaff(db)).find((s) => s.id === other.id)?.secondStep).toBe("authenticator");

    await resetSecondStep(db, owner, other.id);
    const after = (await listPlatformStaff(db)).find((s) => s.id === other.id);
    expect(after?.secondStep).toBeNull();
    expect(await db.select().from(platformSessions)).toEqual([]);
    expect(await db.select().from(platformPasskeys)).toEqual([]);
  });
});
