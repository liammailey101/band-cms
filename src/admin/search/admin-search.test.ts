import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../../tests/fixtures";
import { createSite } from "../artists";
import { createNewsPost } from "../../content/news";
import { createPhotoGallery } from "../../content/photo-galleries";
import { createPage } from "../../page-builder/page-builder";
import { artistRoles } from "../../db/schema";
import { searchAdmin } from "./admin-search";

const db = useTestDb({ beforeEach, afterAll });

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@example.test", isOwner: true });
  const undertones = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  const site = await createSite(db, workspace.id, undertones.id, { name: "Undertones", subdomain: "undertones" });
  await createPage(db, owner, site.id, { title: "Tour dates", slug: "tour" });
  await createNewsPost(db, owner, undertones.id, { title: "Tour announced for spring" });
  await createPhotoGallery(db, owner, other.id, { title: "Tour photos", date: "2026-05-01" });
  return { workspace, owner, undertones, other };
}

describe("admin search", () => {
  it("finds Pages and Content by title across the Artists the Staff member sees, linking to their screens", async () => {
    const { owner } = await given();
    const results = await searchAdmin(db, owner, "midnight-mango", "tour");
    expect(results.map((r) => [r.kind, r.title, r.context])).toEqual([
      ["Page", "Tour dates", "The Undertones · Undertones"],
      ["News post", "Tour announced for spring", "The Undertones"],
      ["Photo gallery", "Tour photos", "Other Band"],
    ]);
    expect(results[0].href).toMatch(/^\/midnight-mango\/pages\/[0-9a-f-]{36}$/);
    expect(results[1].href).toMatch(/^\/midnight-mango\/artists\/[0-9a-f-]{36}\/news\/[0-9a-f-]{36}$/);
  });

  it("shows each role only what it may open: Designers see Pages, Editors see Content, of their own Artists", async () => {
    const { workspace, undertones } = await given();
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "d@example.test" });
    await db.insert(artistRoles).values({ staffId: designer.id, artistId: undertones.id, role: "designer" });
    expect((await searchAdmin(db, designer, "midnight-mango", "tour")).map((r) => r.kind)).toEqual(["Page"]);
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "e@example.test" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: undertones.id, role: "editor" });
    expect((await searchAdmin(db, editor, "midnight-mango", "tour")).map((r) => r.kind)).toEqual(["News post"]);
  });

  it("needs two letters, and treats % and _ as plain text", async () => {
    const { owner } = await given();
    expect(await searchAdmin(db, owner, "midnight-mango", " t ")).toEqual([]);
    expect(await searchAdmin(db, owner, "midnight-mango", "%%")).toEqual([]);
  });
});
