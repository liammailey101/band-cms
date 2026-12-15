import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { sites, workspaces } from "../db/schema";
import { listWorkspaces, workspaceDetail } from "./workspaces";

const db = useTestDb({ beforeEach, afterAll });
const page = { page: 1, size: 25 };
const now = new Date("2026-12-15T12:00:00Z");

async function givenMango() {
  const workspace = await givenWorkspace(db, { name: "Midnight Mango", slug: "midnight-mango" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await db.insert(sites).values([
    { artistId: artist.id, name: "Undertones", subdomain: "undertones", plan: "pro", freeUntil: new Date("2027-12-10T00:00:00Z") },
    { artistId: artist.id, name: "Fan site", subdomain: "fans-site", plan: "plus" },
    { artistId: artist.id, name: "Old", subdomain: "old-site" },
  ]);
  await givenStaff(db, { workspaceId: workspace.id, email: "owner@midnightmango.test", name: "Owner", isOwner: true });
  return workspace;
}

describe("Workspaces in the Platform admin", () => {
  it("lists every Workspace with its status, Sites by Plan and monthly bill", async () => {
    const mango = await givenMango();
    await givenWorkspace(db, { name: "Another Co", slug: "another" });
    const listed = await listWorkspaces(db, {}, page, now);
    expect(listed.items.map((w) => w.name)).toEqual(["Another Co", "Midnight Mango"]);
    expect(listed.items[1]).toMatchObject({ id: mango.id, status: "active", sitesByPlan: { standard: 1, plus: 1, pro: 1 }, freeSites: 1, monthlyBill: 1200 + 1700 });
    expect(listed.items[0]).toMatchObject({ sitesByPlan: { standard: 0, plus: 0, pro: 0 }, monthlyBill: 0 });
  });

  it("finds Workspaces by their name, an Artist, a Site address or a Staff email", async () => {
    await givenMango();
    await givenWorkspace(db, { name: "Another Co", slug: "another" });
    for (const q of ["mango", "undertones", "fans-site", "OWNER@midnight"]) {
      expect((await listWorkspaces(db, { q }, page, now)).items.map((w) => w.name), q).toEqual(["Midnight Mango"]);
    }
    expect((await listWorkspaces(db, { q: "%" }, page, now)).items).toEqual([]);
  });

  it("filters by status and Plan, and sorts newest first", async () => {
    const mango = await givenMango();
    const other = await givenWorkspace(db, { name: "Another Co", slug: "another" });
    await db.update(workspaces).set({ suspendedAt: now, suspendedFor: "by-hand" }).where(eq(workspaces.id, other.id));
    expect((await listWorkspaces(db, { status: "suspended" }, page, now)).items.map((w) => w.id)).toEqual([other.id]);
    expect((await listWorkspaces(db, { status: "active" }, page, now)).items.map((w) => w.id)).toEqual([mango.id]);
    expect((await listWorkspaces(db, { plan: "pro" }, page, now)).items.map((w) => w.id)).toEqual([mango.id]);
    expect((await listWorkspaces(db, { sort: "newest" }, page, now)).items.map((w) => w.id)).toEqual([other.id, mango.id]);
    await db.update(workspaces).set({ closedAt: now }).where(eq(workspaces.id, other.id));
    expect((await listWorkspaces(db, { status: "closed" }, page, now)).items.map((w) => [w.status, w.monthlyBill])).toEqual([["closed", "none"]]);
  });

  it("shows one Workspace's Artists, Sites, Staff and billing", async () => {
    const mango = await givenMango();
    const detail = (await workspaceDetail(db, mango.id, now))!;
    expect(detail.artists).toEqual([
      {
        id: expect.any(String),
        name: "The Undertones",
        sites: [
          expect.objectContaining({ name: "Fan site", plan: "plus", freeUntil: null }),
          expect.objectContaining({ name: "Old", plan: "standard" }),
          expect.objectContaining({ name: "Undertones", plan: "pro", freeUntil: new Date("2027-12-10T00:00:00Z") }),
        ],
      },
    ]);
    expect(detail.staff).toEqual([{ id: expect.any(String), name: "Owner", email: "owner@midnightmango.test", isOwner: true, roles: [] }]);
    expect(detail.billing).toMatchObject({ status: null, hasPaymentDetails: false, monthlyBill: 2900, freeSites: 1 });
    expect(detail.ai).toEqual({ creatorsPaid: 0, creatorsFree: 0, stepPacksPaid: 0, stepPacksFree: 0, freeCreatorsLeft: 0, stepsThisMonth: 0 });
    expect(await workspaceDetail(db, "not-an-id")).toBeNull();
    expect(await workspaceDetail(db, crypto.randomUUID())).toBeNull();
  });
});
