import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { listVisibleArtists, mayOnArtist, requireOnArtist, type ArtistAction } from "./permissions";
import { setStaffRoles } from "./staff";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const nobody = await givenStaff(db, { workspaceId: workspace.id, email: "nobody@x.test" });
  const undertones = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const ash = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await setStaffRoles(db, workspace.id, designer.id, { [undertones.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [undertones.id]: "editor", [ash.id]: "designer" });

  const other = await givenWorkspace(db, { slug: "other-mgmt" });
  const otherOwner = await givenStaff(db, { workspaceId: other.id, email: "owner@y.test", isOwner: true });
  const otherArtist = await givenArtist(db, { workspaceId: other.id, name: "Someone Else" });

  return { owner, designer, editor, nobody, undertones, ash, otherOwner, otherArtist };
}

describe("what each role may do on an Artist", () => {
  it.each<[string, ArtistAction, boolean]>([
    ["owner", "edit-content", true],
    ["owner", "edit-design", true],
    ["designer", "edit-design", true],
    ["designer", "edit-content", false],
    ["editor", "edit-content", true],
    ["editor", "edit-design", false],
    ["nobody", "edit-content", false],
    ["nobody", "edit-design", false],
  ])("%s → %s on The Undertones: %s", async (who, action, allowed) => {
    const team = await givenTeam();
    const staff = team[who as "owner" | "designer" | "editor" | "nobody"];

    expect(await mayOnArtist(db, staff, team.undertones.id, action)).toBe(allowed);
  });

  it("applies roles per Artist: an Editor of one may be the Designer of another", async () => {
    const { editor, undertones, ash } = await givenTeam();

    expect(await mayOnArtist(db, editor, undertones.id, "edit-design")).toBe(false);
    expect(await mayOnArtist(db, editor, ash.id, "edit-design")).toBe(true);
  });

  it("gives an owner nothing on another Workspace's Artist", async () => {
    const { owner, otherArtist } = await givenTeam();

    expect(await mayOnArtist(db, owner, otherArtist.id, "edit-content")).toBe(false);
  });

  it("treats a malformed Artist id as no permission", async () => {
    const { owner } = await givenTeam();

    expect(await mayOnArtist(db, owner, "not-a-uuid", "edit-content")).toBe(false);
  });

  it("requireOnArtist refuses with not-permitted for a visible Artist and not-found for an invisible one", async () => {
    const { designer, undertones, ash } = await givenTeam();

    await expect(requireOnArtist(db, designer, undertones.id, "edit-design")).resolves.toBeUndefined();
    await expect(requireOnArtist(db, designer, undertones.id, "edit-content")).rejects.toMatchObject({
      code: "not-permitted",
    });
    await expect(requireOnArtist(db, designer, ash.id, "edit-design")).rejects.toMatchObject({
      code: "artist-not-found",
    });
  });
});

describe("which Artists Staff see", () => {
  it("shows an owner every Artist in the Workspace", async () => {
    const { owner } = await givenTeam();

    expect((await listVisibleArtists(db, owner)).map((a) => a.name)).toEqual(["Ash", "The Undertones"]);
  });

  it("shows other Staff only the Artists they hold a role on, with that role", async () => {
    const { designer, editor, nobody } = await givenTeam();

    expect((await listVisibleArtists(db, designer)).map((a) => [a.name, a.access.role])).toEqual([
      ["The Undertones", "designer"],
    ]);
    expect((await listVisibleArtists(db, editor)).map((a) => [a.name, a.access.role])).toEqual([
      ["Ash", "designer"],
      ["The Undertones", "editor"],
    ]);
    expect(await listVisibleArtists(db, nobody)).toEqual([]);
  });

  it("never shows another Workspace's Artists", async () => {
    const { otherOwner } = await givenTeam();

    expect((await listVisibleArtists(db, otherOwner)).map((a) => a.name)).toEqual(["Someone Else"]);
  });
});
